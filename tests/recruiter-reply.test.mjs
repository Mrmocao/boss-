import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {composeRecruiterReply,originalReply,verifiedRecruiterReply} from '../src/recruiter-reply.mjs';
import {planWorkflow} from '../src/recruiting-workflow.mjs';

const job={...JSON.parse(await readFile(new URL('../config/concept-art-intern.json',import.meta.url))),delivery:'automatic',acceptedTitles:['原画实习']};
const config={model:{enabled:true,source:'file',baseUrl:'https://model.example',name:'test',apiKey:'test'},jobProfiles:{jobs:[job]}};
const fact=value=>({value,quote:value,source:'chat'});
const analysis={portfolioFacts:{year:fact('2029'),level:fact('本科'),major:fact('动画'),enrollment:fact('在读')},concern:{kind:'none'}};
const candidate={jobTitle:'原画实习',messages:[{direction:'incoming',text:'我是2029届在读，能投吗？'}]};
const plan=planWorkflow(candidate,analysis,{job},config);
function model(...outputs){
  return async()=>{
    assert.ok(outputs.length,'unexpected model call');
    return Response.json({choices:[{message:{content:JSON.stringify(outputs.shift())}}]});
  };
}

test('cohort refusal and its fallback explain both years while preserving the verified action',async()=>{
  const reply='这次实习面向2027届同学，你预计2029年毕业，和本次招聘的届别不匹配。';
  const composed=await composeRecruiterReply(plan,candidate,analysis,config,model({action:'reply',reply},{ok:true}));
  assert.equal(composed.text,reply);
  assert.equal(composed.nextStage,'rejected_screening');
  assert.equal(originalReply(composed),plan.text);
  assert.equal(verifiedRecruiterReply({...composed}),false);
  for(const fetchImpl of [model({action:'reply',reply:'你已经毕业了。'}),model({action:'reply',reply},{ok:false}),async()=>{throw Error('offline');}]){
    const fallback=await composeRecruiterReply(plan,candidate,analysis,config,fetchImpl);
    assert.match(fallback.text,/2027.*2029/);
    assert.doesNotMatch(fallback.text,/已经毕业|未毕业的在校实习生/);
  }
});

test('ordinary planned branches keep automatic fallback when the writer asks for handoff',async()=>{
  const result=await composeRecruiterReply(plan,candidate,analysis,config,model({action:'handoff',reason:'需要人工判断'}));
  assert.equal(result.type,'send');
  assert.equal(result.nextStage,'rejected_screening');
  assert.match(result.text,/2027.*2029/);
  const closing=await composeRecruiterReply(plan,{...candidate,messages:[{direction:'incoming',text:'谢谢，收到。'}]},analysis,config,model({action:'wait',reason:'候选人已收尾'}));
  assert.equal(closing.type,'wait');
  assert.equal(closing.text,undefined);
});

test('waiting for materials allows sourced answers and keeps the collection stage',async()=>{
  const c={...candidate,workflow:{stage:'waiting_email'},messages:[{direction:'incoming',text:'请问投到哪里？'}]};
  const wait={type:'wait',reason:'等待人工核对简历和作品集'};
  const reply='请把简历和作品集发到 zhaopin@youkia.com。';
  const draft={action:'reply',reply,evidence:'简历和作品集'};
  const answer=await composeRecruiterReply(wait,c,{},config,model(draft,{ok:true}));
  assert.equal(answer.messageId,'RECRUITING_ANSWER');
  assert.equal(answer.nextStage,'waiting_email');
  const offline=async()=>{throw Error('timeout');};
  const mailboxQuestion={...c,messages:[{direction:'incoming',text:'作品和简历发到哪个邮箱呢？'}]};
  const fallback=await composeRecruiterReply(wait,mailboxQuestion,{},config,offline);
  assert.equal(fallback.replySource,'rule_model_unavailable');
  assert.equal(fallback.nextStage,'waiting_email');
  assert.match(fallback.text,/zhaopin@youkia.com/);
  for(const invalid of [{...draft,evidence:'明天面试'},{...draft,reply:'发到 fake@example.com。'}]){
    const result=await composeRecruiterReply(wait,c,{},config,model(invalid));
    assert.equal(result.type,'handoff');
  }
});

test('questionnaire link, file and attachment plans retain their delivery action and fixed instructions',async()=>{
  const c={...candidate,messages:[{direction:'incoming',text:'好'}]};
  const subjectNote='\n邮件主题请写：姓名-岗位-提交日期。';
  for(const type of ['send','send_file','reject_attachment']){
    const questionnaire=type!=='reject_attachment';
    const address='hr@example.com';
    const link=type==='send'?' https://example.com/test.xlsx?Expires=2000000000&Signature=x%2By':'';
    const body='请把问卷和简历发到 '+address+'。'+link;
    const reply='好的，填好问卷后，请和简历一起发到 '+address+'。'+link;
    const original={type,messageId:questionnaire?'S3':'S7',delivery:type==='send_file'?'file':undefined,
      nextStage:questionnaire?'waiting_email':'screening',receiptToken:'a',text:body+(questionnaire?subjectNote:''),
      subjectNote:questionnaire?subjectNote:undefined};
    const result=await composeRecruiterReply(original,c,{},config,model({action:'reply',reply},{ok:true}));
    assert.equal(result.replySource,'llm');
    assert.equal(result.type,type);
    assert.equal(result.text,reply+(questionnaire?subjectNote:''));
    assert.equal(result.receiptToken,original.receiptToken);
    const fallback=await composeRecruiterReply(original,c,{},config,model({action:'wait'}));
    assert.equal(fallback.text,original.text);
    assert.equal(fallback.type,type);
  }
});

test('identity replies disclose automation and questionnaire follow-ups use this conversation’s confirmed instructions',async()=>{
  const identity={type:'send',messageId:'IDENTITY',text:'我是自动化招聘助手。'};
  const misleading=await composeRecruiterReply(identity,candidate,{},config,model({action:'reply',reply:'我是人工专员。'}));
  assert.equal(misleading.text,identity.text);
  const c={id:'this',jobTitle:'数值策划',workflow:{stage:'waiting_email'},messages:[{direction:'incoming',text:'请问问卷交到哪里？'}]};
  const instructions='问卷和简历请发到 hr@example.com。';
  const receipt={conversationId:'this',messageId:'S3',status:'sent_confirmed',text:instructions};
  const wait=planWorkflow(c,{concern:{kind:'none'}},{},{},{a:receipt,b:{...receipt,conversationId:'other',text:'其他会话'},c:{...receipt,status:'prepared',text:'未发送'}});
  assert.equal(wait.collectionGuidance,instructions);
  const result=await composeRecruiterReply(wait,c,{},config,model({action:'reply',reply:instructions,evidence:'问卷和简历'},{ok:true}));
  assert.equal(result.replySource,'llm');
  assert.equal(result.nextStage,'waiting_email');
});

test('routine availability questions ask for missing facts instead of escalating',async()=>{
  const routineAnalysis={portfolioFacts:{majorType:fact('非对口'),intent:fact('询问是否还有招聘')},concern:{kind:'none'}};
  const routine={jobTitle:'原画实习',messages:[{direction:'incoming',text:'您好，请问还有招聘吗'}]};
  const routinePlan=planWorkflow(routine,routineAnalysis,{job},config);
  assert.equal(routinePlan.messageId,'S6');
  const result=await composeRecruiterReply(routinePlan,routine,routineAnalysis,config,model({action:'handoff',reason:'普通问题'}));
  assert.equal(result.type,'send');
  assert.equal(result.nextStage,'waiting_clarification');
  assert.match(result.text,/学历|专业|在读|毕业/);
});
