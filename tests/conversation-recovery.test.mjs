import test from 'node:test';
import assert from 'node:assert/strict';
import {ingestSnapshot,dueConversations} from '../src/monitor-core.mjs';
import {rebuildHistoryProgress} from '../src/conversation-recovery.mjs';
import {recoverWorkflow} from '../src/recruiting-workflow.mjs';
const now=100000;
const config={acceptedTitles:['原画'],maxConversations:100,reconcileFromBoss:true,mode:'automatic',debounceMs:30000,expectedAccountDisplayName:'招聘'};
const row={domRowId:'a',name:'新显示名',jobTitle:'原画',identityConfidence:'dom_row_id_unverified',displayTime:'刚刚'};
const snap=(detail=true)=>({account:{displayName:'招聘'},rows:[row,{...row,domRowId:'b',name:'其他候选人'}],selectedRow:row,activity:{lastHumanAt:0,typing:false,hasDraft:false},...(detail?{detail:{account:{displayName:'招聘'},selected:row,candidate:{educationText:['新学校 · 动画 · 本科']},messages:[{direction:'incoming',kind:'text',text:'我本科在读'}]}}:{})});
const state=()=>({account:{displayName:'招聘'},conversations:{a:{id:'a',domRowId:'a',name:'旧显示名',jobTitle:'原画',admitted:true,facts:{bad:'stale'},analysis:{bad:'stale'},pendingAt:1,fingerprint:'old',workflow:{stage:'waiting_email'},clarificationCount:3}},runtime:{listBaselineEstablished:true},controls:{paused:false},events:[],notifications:[],sentIntents:{}});

test('identity change rebuilds facts only after fresh list/detail agreement; other candidates continue',()=>{
 const s=state();ingestSnapshot(s,snap(false),config,now);
 assert.equal(s.conversations.a.name,'旧显示名');assert.ok(s.conversations.a.recoveryPending);
 assert.equal(s.conversations.b.admitted,true);assert.deepEqual(dueConversations(s,config,now+40000),[]);
 ingestSnapshot(s,snap(),config,now+1);
 const c=s.conversations.a;assert.equal(c.name,'新显示名');assert.deepEqual(c.facts,{});assert.equal(c.analysis,undefined);
 assert.equal(c.workflow.stage,'screening');assert.equal(c.clarificationCount,0);assert.equal(c.needsDetail,false);
 assert.equal(c.pendingAt,now+1);assert.equal(c.recoveryPending,undefined);assert.deepEqual(s.runtime.identityConflicts,[]);
 assert.equal(dueConversations(s,config,now+30002)[0].id,'a');
});

test('account mismatch and mismatched live detail are still rejected without mutation',()=>{
 for(const type of ['account','detail']){const s=state(),before=structuredClone(s),view=snap();if(type==='account')view.account.displayName='其他账号';else view.detail.selected={...row,name:'跳转中的页面'};
 assert.throws(()=>ingestSnapshot(s,view,config,now));assert.deepEqual(s,before);}
});

test('live draft and explicit takeover survive recovery',()=>{
 for(const type of ['draft','takeover','queued']){const s=state(),view=snap();
 if(type==='draft')view.activity.hasDraft=true;
 if(type==='takeover')Object.assign(s.conversations.a,{human_handoff:true,handoffReason:'explicit_manual_takeover'});
 if(type==='queued')s.conversations.a.humanReply={text:'人工草稿'};
 ingestSnapshot(s,view,config,now);assert.equal(s.conversations.a.name,'旧显示名');assert.ok(s.conversations.a.recoveryPending);}
});

test('unknown send is reconciled from delivered outgoing history, never from candidate quote',()=>{
 for(const direction of ['incoming','outgoing']){const s=state(),view=snap();s.sentIntents.x={id:'x',conversationId:'a',text:'已经发送的话术',status:'send_unknown'};
 view.detail.messages.unshift({direction,text:'已经发送的话术',displayText:'已读\n已经发送的话术',deliveryStatus:'已读'});
 ingestSnapshot(s,view,config,now);
 assert.equal(s.sentIntents.x.status,direction==='outgoing'?'sent_confirmed':'send_unknown');
 assert.equal(s.conversations.a.human_handoff,direction!=='outgoing');}
});

test('history reconstructs stages and dynamic steps while stale audit cannot override BOSS',()=>{
 const s=state(),view=snap();view.detail.messages.unshift({direction:'outgoing',text:'方便介绍学历吗？'});
 s.sentIntents.old={conversationId:'a',status:'sent_confirmed',messageId:'PORTFOLIO_INVITE',text:'本地旧消息'};
 ingestSnapshot(s,view,config,now);
 rebuildHistoryProgress(s,s.conversations.a,{messages:{S6:{text:'方便介绍学历吗？'}},job:{id:'job',status:'dynamic',flow:{rules:[{id:'r1',action:'reply',text:'方便介绍学历吗？'}]}}},config,now);
 assert.equal(s.conversations.a.workflow.stage,'waiting_clarification');assert.equal(s.conversations.a.clarificationCount,1);
 assert.deepEqual(s.conversations.a.workflow.flowProgress.delivered,['r1']);
 assert.equal(recoverWorkflow(s.conversations.a,s.sentIntents).stage,'waiting_clarification');
});

test('receipt words inside message text do not resolve an unknown send',()=>{
 const s=state(),view=snap();s.sentIntents.x={conversationId:'a',text:'这不是送达状态',status:'send_unknown'};
 view.detail.messages.unshift({direction:'outgoing',text:'这不是送达状态',displayText:'这不是送达状态'});
 ingestSnapshot(s,view,config,now);assert.equal(s.sentIntents.x.status,'send_unknown');assert.equal(s.conversations.a.human_handoff,true);
});

test('page observer reset requests fresh synchronization instead of leaving automatic mode paused',()=>{
 const s=state(),view=snap();view.activity.observerReset=true;
 ingestSnapshot(s,view,config,now);assert.equal(s.controls.paused,false);assert.ok(s.runtime.resyncRequestedAt);assert.ok(s.conversations.a.recoveryPending);
});
