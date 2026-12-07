import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFile,writeFile,mkdir,unlink} from 'node:fs/promises';
import {openSync,closeSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {projectRoot} from './config.mjs';
import {startRecoveryWeb} from './recovery-web.mjs';
import {recoveryDecision,recoverySummary} from './recovery-status.mjs';

const exec=promisify(execFile);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const root=resolve(projectRoot,'.local/service');
const entry=resolve(projectRoot,'src/recruiting-service.mjs');
const readJson=async file=>JSON.parse((await readFile(file,'utf8')).replace(/^\uFEFF/,''));
async function exists(file){try{await readFile(file);return true;}catch(e){if(e.code==='ENOENT')return false;throw e;}}

// A PID alone is insufficient: verify the command and entry path before stopping it.
export async function stopOwnedProcess(pid,script){
  if(!Number.isInteger(pid)||pid<=0||pid===process.pid)return false;
  if(process.platform!=='win32')return false;
  const {stdout}=await exec('powershell.exe',['-NoProfile','-NonInteractive','-Command',`[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false);$p=Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}'; if($p){$p | Select-Object ProcessId,ExecutablePath,CommandLine | ConvertTo-Json -Compress}`],{windowsHide:true,timeout:10000});
  if(!stdout.trim())return true;
  const info=JSON.parse(stdout);
  const command=String(info.CommandLine||'').replaceAll('\\','/').toLowerCase();
  const expected=script.replaceAll('\\','/').toLowerCase();
  const executable=script.endsWith('.py')?'python.exe':'node.exe';
  if(!String(info.ExecutablePath||'').toLowerCase().endsWith(executable)||!command.includes(expected))return false;
  process.kill(pid);return true;
}

export async function readProcessStatus(directory){
  let state,owner;
  try{owner=await readJson(resolve(directory,'daemon.lock/owner.json'));try{state=await readJson(resolve(directory,'state.json'));}catch{state=await readJson(resolve(directory,'recovery-checkpoint.json')).catch(()=>({runtime:{pid:owner.pid}}));}}
  catch{return {running:false};}
  let running=false;try{process.kill(owner.pid,0);running=owner.pid===state.runtime?.pid;}catch{}
  return {...state.runtime,running,pid:owner.pid,paused:!!state.controls?.paused};
}

export async function runRecoverySupervisor(){
  await mkdir(root,{recursive:true});
  let stopped=false,busy=false,lastAttemptAt=0,lastResyncAt=0,lastRecoveryAt=null,httpFailures=0,latest={state:'recovering',message:'正在检查服务…',monitors:[]},child;
  const history=[];
  try{history.push(...(await readJson(resolve(root,'recovery.json'))).history.slice(-40));}catch{}
  const event=(state,message)=>{if(history.at(-1)?.state!==state||history.at(-1)?.message!==message)history.push({state,message,at:new Date().toISOString()});while(history.length>40)history.shift();};
  const launch=()=>{
    const out=openSync(resolve(root,'service.stdout.log'),'a'),err=openSync(resolve(root,'service.stderr.log'),'a');
    try{child=spawn(process.execPath,[entry,'run'],{cwd:projectRoot,windowsHide:true,stdio:['ignore',out,err]});child.on('error',()=>event('attention','服务暂未启动成功，系统将重试。'));child.on('exit',(code,signal)=>event('process_exit',`服务进程已退出（${signal||code||0}），正在检查恢复条件。`));}finally{closeSync(out);closeSync(err);}
  };
  const requestRecovery=async()=>{
    await unlink(resolve(root,'supervisor-stop')).catch(e=>{if(e.code!=='ENOENT')throw e;});
    await writeFile(resolve(root,'resync-request'),'requested');
    lastResyncAt=Date.now();event('requested','招聘人员请求重新连接并同步 BOSS。');
    // The normal health loop decides whether a restart is needed. A healthy
    // process handles resync through its single-writer queue.
  };
  let web;
  try{web=await startRecoveryWeb({getStatus:async()=>latest,onRecover:requestRecovery});}
  catch(e){if(e.code==='EADDRINUSE')return;throw e;}
  const signal=()=>{stopped=true;};process.on('SIGTERM',signal);process.on('SIGINT',signal);
  try{
    while(!stopped){
      if(busy){await sleep(1000);continue;}busy=true;
      try{
        const service=await readProcessStatus(root),manualStop=await exists(resolve(root,'supervisor-stop'));
        if(service.running&&!manualStop){try{const response=await fetch('http://127.0.0.1:19336/health',{signal:AbortSignal.timeout(2500)});const body=await response.json();if(!response.ok||body.app!=='boss-recruiting-service')throw Error();httpFailures=0;}catch{httpFailures++;}}else httpFailures=0;
        service.httpFailures=httpFailures;
        const decision=recoveryDecision(service,{manualStop,lastAttemptAt});
        if(decision.action!=='none'){
          lastAttemptAt=Date.now();event('recovering',decision.message);
          if(decision.action==='start'){
            // A just-spawned child may not have published its lock yet.
            if(!child||child.exitCode!==null||child.signalCode)launch();
          }else if(await stopOwnedProcess(service.pid,entry)){
            await sleep(500);launch();
          }else event('attention','无法自动恢复服务，请使用恢复页面提供的诊断信息联系管理员。');
        }
        const monitors=[];
        for(const item of service.monitorProfiles||[]){
          if(!item.selected){monitors.push({profile:item.profile,selected:false,state:'stopped',message:'未启用',health:'stopped'});continue;}
          const status=await readProcessStatus(resolve(projectRoot,'.local/monitor',item.profile));
          const d=recoveryDecision(status,{manualStop});
          monitors.push({profile:item.profile,selected:true,state:d.state,health:status.health,message:d.message,observedAt:status.lastObservationAt||null,recovery:status.recovery||null});
        }
        if(service.running&&decision.state==='ready'&&history.at(-1)?.state==='recovering'){lastRecoveryAt=new Date().toISOString();event('ready','服务已恢复，正在重新核对 BOSS 聊天。');}
        latest=recoverySummary(service,monitors,{...decision,lastRecoveryAt,history});
        latest.lastRequestedAt=lastResyncAt?new Date(lastResyncAt).toISOString():null;
        await writeFile(resolve(root,'recovery.json'),JSON.stringify({...latest,history},null,2));
        await writeFile(resolve(root,'supervisor.json'),JSON.stringify({pid:process.pid,kind:'node-recovery',heartbeatAt:new Date().toISOString()}));
      }catch(e){latest={...latest,state:'attention',message:'恢复检查暂未完成，系统会继续重试。',checkedAt:new Date().toISOString()};event('attention',latest.message);}
      finally{busy=false;}
      await sleep(5000);
    }
  }finally{await new Promise(r=>web.close(r));process.off('SIGTERM',signal);process.off('SIGINT',signal);}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)runRecoverySupervisor().catch(()=>{process.exitCode=1;});
