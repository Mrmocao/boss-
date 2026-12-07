import {readFile,writeFile,unlink} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {getModelSettings} from './monitor-model.mjs';
import {renameWithRetry} from './monitor-store.mjs';

const fail=code=>{throw Object.assign(new Error(code),{code});};
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const hashModel=model=>createHash('sha256').update(JSON.stringify({
  enabled:model?.enabled===true,protocol:model?.protocol||'openai-compatible',
  baseUrl:model?.baseUrl||'',name:model?.name||'',timeoutMs:model?.timeoutMs??30000,
  allowPrivateHttp:model?.allowPrivateHttp===true,apiKey:model?.apiKey||''
})).digest('hex');

async function readConfig(path){
  try{return JSON.parse((await readFile(path,'utf8')).replace(/^\uFEFF/,''));}
  catch{fail('AI_CONFIG_READ_FAILED');}
}

export async function readAiConfigSettings(path){
  const config=await readConfig(path),model=config.model||{};
  return {revision:hashModel(model),model:{
    enabled:model.enabled===true,protocol:model.protocol||'openai-compatible',
    baseUrl:model.baseUrl||'',name:model.name||'',timeoutMs:model.timeoutMs??30000,
    allowPrivateHttp:model.allowPrivateHttp===true,apiKeyConfigured:!!String(model.apiKey||'').trim()
  }};
}

function clean(input,current){
  if(!object(input)||typeof input.enabled!=='boolean'||typeof input.baseUrl!=='string'||input.baseUrl.length>2000
    ||typeof input.name!=='string'||input.name.length>120||typeof input.timeoutMs!=='number'
    ||!Number.isInteger(input.timeoutMs)||input.timeoutMs<50||input.timeoutMs>120000
    ||typeof input.allowPrivateHttp!=='boolean')fail('INVALID_AI_CONFIG');
  const apiKey=typeof input.apiKey==='string'&&input.apiKey.trim()?input.apiKey.trim():current.apiKey||'';
  if(apiKey.length>2000)fail('INVALID_AI_CONFIG');
  return {enabled:input.enabled,protocol:'openai-compatible',baseUrl:input.baseUrl.trim(),name:input.name.trim(),
    apiKey,timeoutMs:input.timeoutMs,allowPrivateHttp:input.allowPrivateHttp};
}

const queues=new Map();
export async function saveAiConfigSettings(path,input){
  const previous=queues.get(path)||Promise.resolve();
  const task=previous.catch(()=>{}).then(async()=>{
    const original=await readConfig(path),current=original.model||{};
    if(typeof input?.revision!=='string'||input.revision!==hashModel(current))fail('SETTINGS_CHANGED');
    const model=clean(input,current);
    const settings=getModelSettings({model:{...model,source:'file'}});
    if(settings.invalid)fail(settings.invalid);
    if(model.enabled&&!settings.ready)fail('MODEL_FIELDS_REQUIRED');
    if(current.apiKey&&model.baseUrl!==current.baseUrl&&!input.apiKey?.trim()&&model.baseUrl&&
      URL.parse(current.baseUrl)?.origin!==new URL(model.baseUrl).origin)fail('NEW_KEY_REQUIRED');
    const latest=await readConfig(path);
    if(hashModel(latest.model||{})!==input.revision)fail('SETTINGS_CHANGED');
    const next={...latest,model:{...(latest.model||{}),...model}};
    const temp=resolve(dirname(path),`.ai-config-${randomUUID()}.tmp`);
    try{await writeFile(temp,JSON.stringify(next,null,2)+'\n',{flag:'wx',mode:0o600});await renameWithRetry(temp,path);}
    finally{await unlink(temp).catch(()=>{});}
    return {...await readAiConfigSettings(path),saved:true};
  });
  queues.set(path,task);
  try{return await task;}finally{if(queues.get(path)===task)queues.delete(path);}
}
