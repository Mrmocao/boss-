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

test('silence and handoff never carry a send action or advance the workflow',async()=>{
  for(const action of ['wait','handoff']){
    const result=await composeRecruiterReply(plan,candidate,analysis,config,model({action,reason:'本轮来信说明'}));
    assert.equal(result.type,action);
    assert.equal(result.text,undefined);
    assert.equal(result.nextStage,undefined);
  }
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
