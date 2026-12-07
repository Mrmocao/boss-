import {createHash} from 'node:crypto';
import {portfolioTemplates} from './portfolio-workflow.mjs';

const normalize=value=>String(value||'').replace(/\s+/g,' ').trim();
export const technicalHandoff=reason=>/^(?:IDENTITY_CHANGED|DETAIL_IDENTITY_CHANGED|CONVERSATION_MISMATCH|message_window_discontinuity|unrecognized_outgoing_message|MODEL_[A-Z_]+|AUTOMATION_ERROR)$/.test(reason||'');
export function recoveryProtected(c){
  return !!(c.humanReply||c.handoff?.draftPresent||c.handoff?.replyQueued||c.handoffReason==='explicit_manual_takeover');
}

// A fresh, twice-verified BOSS detail is the source of facts. Never merge stale
// facts from a previous display name into the new observation.
export function rebuildConversation(state,row,detail,now=Date.now()){
  const prior=state.conversations[row.domRowId];
  if(prior&&recoveryProtected(prior))return false;
  const outgoing=detail.messages.filter(m=>m.direction==='outgoing').map(m=>m.text||m.displayText||'').filter(Boolean);
  const at=new Date(now).toISOString();
  const unknown=Object.values(state.sentIntents||{}).filter(i=>i.conversationId===row.domRowId&&['send_attempt_started','send_unknown'].includes(i.status));
  for(const intent of unknown){
    const observed=intent.text&&detail.messages.find(m=>m.direction==='outgoing'&&normalize(m.text)===normalize(intent.text)&&/^(已读|送达)$/.test(m.deliveryStatus||''));
    if(observed){intent.status='sent_confirmed';intent.receipt={status:'history_verified',observedAt:at,source:'boss_history'};}
  }
  const unresolved=unknown.some(i=>i.status!=='sent_confirmed');
  const fresh={id:row.domRowId,domRowId:row.domRowId,name:row.name,jobTitle:row.jobTitle,
    admitted:prior?.admitted!==false,admittedAt:prior?.admittedAt||at,firstObservedAt:prior?.firstObservedAt||at,
    knownOutboundContents:outgoing,workflow:{stage:'screening'},clarificationCount:0,
    human_handoff:unresolved,status:unresolved?'human_review':'pending_information',needsDetail:true,pendingAt:null,
    recovery:{state:'rebuilt',attempts:(prior?.recovery?.attempts||0)+1,reason:prior?.recoveryPending?.reason||'boss_resync',at,previousName:prior?.name,
      observedName:row.name,historyMessages:detail.messages.length},historyRebuildPending:true};
  if(unresolved){fresh.handoffReason='SEND_RECEIPT_UNKNOWN';fresh.handoff={reason:'SEND_RECEIPT_UNKNOWN',openedAt:at,autoResumeBlocked:true};}
  state.conversations[row.domRowId]=fresh;
  state.events.push({type:'conversation_rebuilt',conversationId:row.domRowId,at,reason:fresh.recovery.reason,historyMessages:detail.messages.length});
  state.notifications.push({type:'conversation_rebuilt',conversationId:row.domRowId,reason:'已根据 BOSS 最新资料和聊天重新核对流程',at});
  return true;
}

// Only literal configured messages or literal audited sends establish completed
// stages. Arbitrary text in a candidate message never counts as our prior send.
export function rebuildHistoryProgress(state,c,policy,config,now=Date.now()){
  if(!c.historyRebuildPending)return;
  const outgoing=(c.messages||[]).filter(m=>m.direction==='outgoing'&&m.text);
  const normalizeText=normalize;
  const matches=text=>outgoing.find(m=>normalizeText(m.text)===normalizeText(text));
  const observed=[];
  for(const intent of Object.values(state.sentIntents||{})){
    if(intent.conversationId!==c.id||intent.status!=='sent_confirmed'||!matches(intent.text))continue;
    observed.push(intent);
  }
  const templates=[];
  for(const [id,message] of Object.entries(policy.messages||{})){
    if(message?.text&&!/\{[A-Z_]+\}/.test(message.text))templates.push({messageId:id,text:message.text});
  }
  const job=policy.job;
  if(job?.status==='manual_portfolio'){
    const t=portfolioTemplates(job.prompt);
    templates.push({messageId:'PORTFOLIO_INVITE',text:t.S2},{messageId:'S6',text:t.S5});
  }
  for(const item of templates){
    const message=matches(item.text);if(!message)continue;
    const id='history-'+createHash('sha256').update(config.expectedAccountDisplayName+'|'+c.id+'|'+message.text).digest('hex').slice(0,28);
    const intent={id,conversationId:c.id,messageId:item.messageId,text:message.text,status:'sent_confirmed',source:'boss_history',receipt:{status:'history_verified',observedAt:new Date(now).toISOString()}};
    state.sentIntents[id]??=intent;observed.push(intent);
  }
  c.workflow={stage:'screening'};
  if(observed.some(i=>['S3','PORTFOLIO_INVITE'].includes(i.messageId)))c.workflow.stage='waiting_email';
  else if(observed.some(i=>i.messageId==='S1'))c.workflow.stage='waiting_consent';
  else if(observed.some(i=>i.messageId==='S6'))c.workflow.stage='waiting_clarification';
  c.clarificationCount=observed.some(i=>i.messageId==='S6')?1:0;
  if(job?.status==='dynamic')c.workflow.flowProgress={jobId:job.id,delivered:job.flow.rules.filter(r=>r.action==='reply'&&matches(r.text)).map(r=>r.id)};
  c.historyRebuildPending=false;c.historyAuthoritative=true;
}
