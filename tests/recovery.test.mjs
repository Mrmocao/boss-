import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {recoveryDecision,recoverySummary} from '../src/recovery-status.mjs';
import {startRecoveryWeb} from '../src/recovery-web.mjs';
import {MonitorStore} from '../src/monitor-store.mjs';

test('watchdog restarts dead and hung processes, backs off, preserves stop and identifies login',()=>{
 const now=1000000;
 assert.equal(recoveryDecision({running:false},{now}).action,'start');
 assert.equal(recoveryDecision({running:true,httpFailures:3,heartbeatAt:new Date(now).toISOString()},{now}).action,'restart');
 assert.equal(recoveryDecision({running:true,heartbeatAt:new Date(now-181000).toISOString()},{now}).action,'restart');
 assert.equal(recoveryDecision({running:false},{now,manualStop:true}).state,'stopped');
 assert.equal(recoveryDecision({running:false},{now,lastAttemptAt:now-5000}).action,'none');
 assert.equal(recoveryDecision({running:true,heartbeatAt:new Date(now).toISOString(),lastError:'LOGIN_SUSPECTED'},{now}).state,'needs_login');
 assert.equal(recoveryDecision({running:true,heartbeatAt:new Date(now).toISOString(),paused:true},{now}).state,'paused');
 assert.equal(recoverySummary({running:false},[],{}).state,'recovering');
});

test('recovery page works without main server; writes require local origin and CSRF',async t=>{
 let requests=0;const server=await startRecoveryWeb({port:0,getStatus:async()=>({state:'recovering',serviceRunning:false}),onRecover:async()=>requests++});
 t.after(()=>new Promise(r=>server.close(r)));const base='http://127.0.0.1:'+server.address().port;
 const page=await(await fetch(base)).text(),token=/name="csrf" content="([a-f0-9]+)"/.exec(page)[1];
 assert.match(page,/运行与恢复/);assert.equal((await(await fetch(base+'/api/status')).json()).serviceRunning,false);
 assert.equal((await fetch(base+'/api/recover',{method:'POST'})).status,403);
 assert.equal((await fetch(base+'/api/recover',{method:'POST',headers:{Origin:'https://example.org','X-CSRF-Token':token}})).status,403);
 assert.equal((await fetch(base+'/api/recover',{method:'POST',headers:{Origin:base,'X-CSRF-Token':token}})).status,202);assert.equal(requests,1);
 assert.equal((await fetch(base+'/state.json')).status,404);
});

test('corrupt working cache restores checkpoint and protects interrupted send',async t=>{
 const root=await mkdtemp(join(tmpdir(),'boss-recovery-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const first=await new MonitorStore(root,{recoverCorrupt:true}).init();
 await first.transaction(s=>{s.conversations.a={id:'a',name:'候选人'};s.sentIntents.send={conversationId:'a',text:'已开始发送',status:'send_attempt_started'};});await first.close();
 await writeFile(join(root,'state.json'),'{broken');
 const second=await new MonitorStore(root,{recoverCorrupt:true}).init();t.after(()=>second.close());
 assert.equal(second.snapshot().conversations.a.name,'候选人');assert.equal(second.snapshot().sentIntents.send.status,'send_unknown');
 assert.equal(second.snapshot().conversations.a.human_handoff,true);assert.ok(second.snapshot().events.some(e=>e.type==='cache_restored'));
 assert.equal(JSON.parse(await readFile(join(root,'state.json'),'utf8')).sentIntents.send.status,'send_unknown');
});
