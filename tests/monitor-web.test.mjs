import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDashboardPayload } from '../src/monitor-web.mjs';

test('dashboard exposes admitted workflow state and keeps external actions explicit', () => {
  const payload=buildDashboardPayload({account:{displayName:'汪女士'},conversations:{c1:{id:'c1',admitted:true,name:'候选人',jobTitle:'数值策划',status:'waiting_reply',messages:[{direction:'incoming',text:'愿意了解'}],draft:'S1 草稿'}},notifications:[{type:'draft_ready',conversationId:'c1',at:'2026-11-09T00:00:00Z'}],sentIntents:{i1:{id:'i1',conversationId:'c1',status:'sent_confirmed',workflowStage:'s1_consent'}}},{running:true,responsive:true,runtime:{health:'observing'}});
  assert.equal(payload.conversations.length,1);assert.equal(payload.conversations[0].draft,'S1 草稿');assert.equal(payload.sentIntents[0].workflowStage,'s1_consent');assert.equal(payload.mailbox.status,'awaiting_configuration');assert.equal(payload.assessment.status,'link_required');
});

test('dashboard excludes non-admitted baseline rows', () => {
  const payload=buildDashboardPayload({conversations:{old:{id:'old',admitted:false,name:'历史候选人'}},notifications:[],sentIntents:{}},{running:false});
  assert.equal(payload.conversations.length,0);
});

test('portfolio detail compares verified facts with the selected job and shows the current handoff', () => {
  const job={acceptedTitles:['角色原画'],status:'manual_portfolio',education:['本科'],cohort:'2027',blockedGrades:[],majors:['动画']};
  const fact=value=>({value,source:'candidate_message',quote:value});
  const c={id:'art',jobTitle:'角色原画',human_handoff:true,handoff:{reason:'explicit_manual_takeover',reviewReason:'等待核验'},
    analysis:{portfolioFacts:{level:fact('本科'),major:fact('动画'),year:fact('2027'),enrollment:fact('在读')}}};
  const detail=()=>buildDashboardPayload({conversations:{art:c}},{},[job]).conversations[0];
  assert.match(detail().assessmentDetail.conclusion,/基本达标/);
  assert.equal(detail().assessmentDetail.reason,'人工已接管该会话');
  assert.equal(detail().assessmentDetail.review,'等待核验');
  assert.match(detail().assessmentDetail.rows.find(r=>r.label==='专业').evidence,/候选人来信.*动画/);
  delete c.analysis.portfolioFacts.year;
  c.human_handoff=false;
  assert.equal(detail().assessmentDetail.rows.find(r=>r.label==='毕业届别').value,'待核实');
  assert.match(detail().assessmentDetail.conclusion,/待补充/);
  assert.equal(detail().assessmentDetail.reason,null);
  assert.doesNotMatch(detail().summaryPreview,/待处理/);
});

test('message tags require a confirmed, unambiguous receipt in the same conversation',()=>{
  const outgoing=text=>({direction:'outgoing',text});
  const messages=['模型生成','工作台人工','重复','重复','未知','仅排队'].map(outgoing);
  const intent=(text,extra)=>({conversationId:'c',text,status:'sent_confirmed',replySource:'llm',...extra});
  const sentIntents=[intent('模型生成'),intent('工作台人工',{messageId:'HUMAN'}),intent('重复'),
    intent('未知',{conversationId:'other'}),intent('仅排队',{status:'prepared'})];
  const state={conversations:{c:{id:'c',messages}},sentIntents};
  const thread=buildDashboardPayload(state,{}).conversations[0];
  assert.deepEqual(thread.messages.map(m=>m.replySource),['ai','human',undefined,undefined,undefined,undefined]);
});

test('all confirmed automatic replies show as AI and expose the conversation marker',()=>{
  const state={conversations:{c:{id:'c',admitted:true,name:'候选人',jobTitle:'数值策划',messages:[
    {direction:'incoming',text:'您好'},
    {direction:'outgoing',text:'自动配置话术'},
    {direction:'outgoing',text:'人工回复'},
  ]}},sentIntents:[
    {conversationId:'c',text:'自动配置话术',messageId:'S1',status:'sent_confirmed',replySource:'configured'},
    {conversationId:'c',text:'人工回复',messageId:'HUMAN',status:'sent_confirmed',replySource:'configured'},
  ]};
  const thread=buildDashboardPayload(state,{}).conversations[0];
  assert.equal(thread.aiReply,true);
  assert.equal(thread.humanReply,true);
  assert.deepEqual(thread.messages.map(m=>m.replySource),[undefined,'ai','human']);
});
