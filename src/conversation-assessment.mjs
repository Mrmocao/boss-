import {screenPortfolio} from './portfolio-workflow.mjs';
import {handoffReasonText} from './notification-text.mjs';

const stepLabels={S2:'基本达标',S3:'学历、届别或在读阶段不符',S4:'专业不符',S5:'资料待补充',S7:'需要复核',wait:'等待补充资料'};
const sourceLabels={chat:'候选人来信',candidate_message:'候选人来信',profile:'BOSS 资料',profile_education:'BOSS 资料',resume:'简历'};

export function conversationAssessment(c,job){
  const rows=[];
  const add=(label,value,requirement='',fact)=>rows.push({label,value:value||'待核实',requirement,
    evidence:fact?.quote?[(sourceLabels[fact.source]||'资料原文'),fact.quote].join(' · '):''});
  const analysis=c.analysis||{};
  const facts=analysis.portfolioFacts;
  const education=c.detail?.candidate?.educationText;
  const result=c.plan?.screening||c.screening;
  let conclusion=result?.outcome==='pass'?'已通过初筛':result?.outcome==='matched'?'已命中岗位规则':'待核实';
  const stage=c.workflow?.stage||c.status;
  if(stage==='rejected_screening')conclusion='初筛未通过';
  if(stage==='waiting_clarification')conclusion='等待补充资料';
  if(job?.status==='manual_portfolio'||facts){
    const portfolio=job?.status==='manual_portfolio'?job:null;
    add('学历',facts?.level?.value,portfolio?.education?.join('、'),facts?.level);
    add('毕业届别',facts?.year?.value,portfolio?.cohort&&portfolio.cohort+' 届',facts?.year);
    add('学籍',facts?.enrollment?.value,portfolio?'在读':'',facts?.enrollment);
    if(facts?.grade)add('年级',facts.grade.value,portfolio?.blockedGrades?.length?'排除'+portfolio.blockedGrades.join('、'):'',facts.grade);
    let majorRequirement='按岗位专业名单核验';
    if(portfolio?.majors&&facts?.major)majorRequirement=portfolio.majors.includes(facts.major.value)?'在接受名单内':'名单外，需核对专业方向';
    add('专业',facts?.major?.value,majorRequirement,facts?.major);
    if(portfolio?.majors&&portfolio.education&&portfolio.blockedGrades&&facts)conclusion='按当前要求：'+stepLabels[screenPortfolio(portfolio,facts,c.clarificationCount>0).step];
  }else if(job?.status==='dynamic'||analysis.matches?.length){
    if(analysis.matches?.length)conclusion='已命中岗位规则';
    for(const m of analysis.matches||[]){
      const rule=job?.flow?.rules?.find(r=>r.id===m.id);
      add('规则依据',m.quote,rule?.condition||'',m);
    }
    if(result?.reason&&!rows.length)add('匹配条件',result.reason);
  }else{
    const records=analysis.education?.length?analysis.education:result?.evidence||[];
    for(const e of records.filter(e=>e?.level||e?.major)){
      const stage={graduated:'已毕业',senior:'本科大四',other:'其他阶段'}[e.stage];
      add('教育经历',[e.level==='unknown'?'':e.level,e.major,stage].filter(Boolean).join(' · '),job?.education?.join('、'),e);
    }
    if(job?.intent||analysis.intent?.value==='yes')add('岗位意向',{yes:'已明确',no:'不匹配'}[analysis.intent?.value],job?.intent,analysis.intent);
  }
  if(Array.isArray(education)&&education.length&&!rows.some(row=>row.label==='教育经历'))
    add('在线教育记录',education.join('；'));
  let reason=null;
  if(c.human_handoff)reason=handoffReasonText(c.handoff?.reason||c.handoffReason);
  else if(c.status==='blocked_config')reason=c.plan?.reason||'流程配置待补齐';
  if(c.human_handoff&&analysis.concern?.quote)add('相关来信',analysis.concern.quote);
  const review=c.human_handoff&&c.handoff?.reviewReason?handoffReasonText(c.handoff.reviewReason):null;
  return {conclusion,rows,reason,review:review!==reason?review:null};
}
