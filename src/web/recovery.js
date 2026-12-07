'use strict';
const $=id=>document.getElementById(id);
const labels={ready:'运行正常',recovering:'正在恢复',reconnecting:'正在重新连接',syncing:'正在同步聊天',needs_login:'需要登录',paused:'已暂停',stopped:'已停止',attention:'需要关注'};
const format=value=>value?new Date(value).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'}):'尚无记录';
const node=(tag,value)=>{const e=document.createElement(tag);e.textContent=value;return e;};
let polling=false;
async function refresh(){
  if(polling)return;polling=true;
  try{
    const response=await fetch('/api/status',{cache:'no-store',signal:AbortSignal.timeout(5000)});if(!response.ok)throw Error();
    const status=await response.json();
    $('state').textContent=labels[status.state]||'正在检查';$('state').className='badge'+(status.state==='ready'?'':' warn');
    $('status-title').textContent=status.message;$('updated').textContent='最近检查：'+format(status.checkedAt);
    $('accounts').replaceChildren(...(status.monitors||[]).filter(m=>m.selected).map(m=>{
      const row=node('div','');row.append(node('strong','招聘账号 · '+m.profile),node('p',m.message),node('small','最近同步：'+format(m.observedAt)));return row;
    }));
    const entries=(status.history||[]).slice().reverse();
    $('history').replaceChildren(...(entries.length?entries.map(item=>node('li',format(item.at)+' · '+item.message)):[node('li','暂未发生需要恢复的故障。')]));
    $('diagnostics').textContent=JSON.stringify(status,null,2);
  }catch{$('state').textContent='检查暂未完成';$('state').className='badge warn';$('status-title').textContent='恢复中心暂未响应，正在重试。';}
  finally{polling=false;}
}
$('refresh').onclick=refresh;
$('recover').onclick=async()=>{
  const b=$('recover');b.disabled=true;b.setAttribute('aria-busy','true');$('feedback').textContent='正在提交恢复请求…';
  try{const response=await fetch('/api/recover',{method:'POST',headers:{'X-CSRF-Token':document.querySelector('meta[name="csrf"]').content},signal:AbortSignal.timeout(10000)});if(!response.ok)throw Error();$('feedback').textContent='已请求重新连接。请留在此页查看自动恢复进度。';await refresh();}
  catch{$('feedback').textContent='请求暂未成功，请稍后重试。';}
  finally{b.disabled=false;b.removeAttribute('aria-busy');}
};
$('copy').onclick=async()=>{try{await navigator.clipboard.writeText($('diagnostics').textContent);$('feedback').textContent='诊断信息已复制。';}catch{const selection=getSelection(),range=document.createRange();range.selectNodeContents($('diagnostics'));selection.removeAllRanges();selection.addRange(range);$('diagnostics').focus();$('feedback').textContent='已选中诊断信息，请按 Ctrl+C 复制。';}};
refresh();setInterval(refresh,5000);
