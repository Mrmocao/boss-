export const HEARTBEAT_TIMEOUT_MS=180000;
export function recoveryDecision(status,{now=Date.now(),manualStop=false,lastAttemptAt=0}={}){
  if(manualStop)return {action:'none',state:'stopped',message:'已手动停止。点击恢复运行后继续。'};
  if(now-lastAttemptAt<30000)return {action:'none',state:'recovering',message:'正在恢复服务，请稍候…'};
  if(!status?.running)return {action:'start',state:'recovering',message:'服务已退出，正在自动重新启动。'};
  if(status.httpFailures>=3)return {action:'restart',state:'recovering',message:'工作台连续未响应，正在自动恢复服务。'};
  const heartbeat=Date.parse(status.heartbeatAt||status.startedAt||'');
  if(!Number.isFinite(heartbeat)||now-heartbeat>HEARTBEAT_TIMEOUT_MS)return {action:'restart',state:'recovering',message:'服务长时间未响应，正在自动恢复。'};
  if(status.paused)return {action:'none',state:'paused',message:'自动处理已暂停，可在工作台恢复。'};
  if(/LOGIN|ACCOUNT_CHANGED|ACCOUNT_UNVERIFIED|VERIFICATION|NO_VERIFIED/.test(status.lastError||''))return {action:'none',state:'needs_login',message:'请在 BOSS 专用窗口完成登录或验证，系统会自动继续。'};
  if(status.lastError||status.health==='disconnected')return {action:'none',state:'reconnecting',message:'正在重新连接 BOSS 并核对聊天，暂不发送消息。'};
  if(['queued','scanning','retrying','rebuilding'].includes(status.recovery?.state))return {action:'none',state:'syncing',message:status.recovery.message||'正在重新核对 BOSS 聊天。'};
  return {action:'none',state:'ready',message:'服务正在运行。'};
}

export function recoverySummary(service,monitors,guardian){
  const affected=monitors.filter(m=>m.selected&&(m.state!=='ready'||m.health!=='observing'));
  const state=guardian?.state==='stopped'?'stopped':!service?.running?'recovering':affected.length?affected[0].state:guardian?.state==='attention'?'attention':'ready';
  return {state,message:state==='ready'?'服务正常，正在同步 BOSS 消息。':guardian?.state==='stopped'?guardian.message:affected[0]?.message||guardian?.message||'正在恢复服务…',
    checkedAt:new Date().toISOString(),serviceRunning:!!service?.running,monitors,
    lastRecoveryAt:guardian?.lastRecoveryAt||null,history:(guardian?.history||[]).slice(-12)};
}
