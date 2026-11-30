import {screenPortfolio} from './portfolio-workflow.mjs';
import {handoffReasonText} from './notification-text.mjs';

const stepLabels={S2:'基本达标',S3:'学历、届别或在读阶段不符',S4:'专业不符',S5:'资料待补充',S7:'需要复核',wait:'等待补充资料'};
const sourceLabels={chat:'候选人来信',candidate_message:'候选人来信',profile:'BOSS 资料',profile_education:'BOSS 资料',resume:'简历'};

export function conversationAssessment(c,job){
  const rows=[];
  const add=(label,value,requirement='',fact,verdict)=>rows.push({label,verdict,value:value||'待核实',requirement,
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
    const compare=(value,accepted)=>value&&accepted?.length?(accepted.includes(value)?'达标':'不达标'):'待核实';
    const level=facts?.level?.value;
    const normalized={大学本科:'本科',大学专科:'专科',硕士研究生:'硕士',博士研究生:'博士'}[level]||level;
    const knownLevel=['小学','初中','中专','中职','职高','高中','大专','专科','本科','硕士','博士'].includes(normalized);
    add('学历',level,portfolio?.education?.join('、'),facts?.level,knownLevel?compare(normalized,portfolio?.education):'待核实');
    add('毕业届别',facts?.year?.value,portfolio?.cohort&&portfolio.cohort+' 届',facts?.year,compare(facts?.year?.value,portfolio?.cohort?[portfolio.cohort]:[]));
    add('学籍',facts?.enrollment?.value,portfolio?'在读':'',facts?.enrollment,compare(facts?.enrollment?.value,portfolio?['在读']:[]));
    if(portfolio?.blockedGrades?.length||facts?.grade){
      const grade=facts?.grade?.value;
      add('年级',grade,portfolio?.blockedGrades?.length?'排除'+portfolio.blockedGrades.join('、'):'',facts?.grade,
        grade&&portfolio?(portfolio.blockedGrades.includes(grade)?'不达标':'达标'):'待核实');
    }
    const major=facts?.major?.value;
    let majorVerdict='待核实';
    if(major&&portfolio?.majors)majorVerdict=portfolio.majors.includes(major)?'达标':facts.majorType?.quote?.includes(major)?'不达标':'需复核';
    add('专业',major,portfolio?.majors?.join('、'),facts?.major,majorVerdict);
    if(portfolio?.majors&&portfolio.education&&portfolio.blockedGrades&&facts)conclusion='按当前要求：'+stepLabels[screenPortfolio(portfolio,facts,c.clarificationCount>0).step];
  }else if(job?.status==='dynamic'||analysis.matches?.length){
    if(analysis.matches?.length)conclusion='已命中岗位规则';
    for(const rule of job?.flow?.rules||[]){
      const match=analysis.matches?.find(m=>m.id===rule.id);
      add('流程条件',match?.quote,rule.condition,match,match?'已命中':'待核实');
    }
    if(result?.reason&&!rows.length)add('匹配条件',result.reason);
  }else{
    const records=(analysis.education?.length?analysis.education:result?.evidence||[]).filter(e=>e?.level||e?.major);
    for(const e of records.length?records:[{}]){
      const stage={graduated:'已毕业',senior:'本科大四',other:'其他阶段'}[e.stage];
      const level=e.level==='unknown'?'':e.level;
      if(job?.education){
        add('学历',level,job.education.join('、'),e,level?(job.education.includes(level)?'达标':'不达标'):'待核实');
        add('学业阶段',stage,job.senior?'已毕业或本科大四':'已毕业',e.stageEvidence,
          stage?(e.stage==='graduated'||(e.stage==='senior'&&job.senior)?'达标':'不达标'):'待核实');
        const allowed=job.majors||[],excluded=job.excluded||[];
        const requirement=[allowed.join('、'),excluded.length?'排除'+excluded.join('、'):''].filter(Boolean).join('；');
        if(requirement)add('专业',e.major,requirement,e,!e.major?'待核实':excluded.includes(e.major)?'不达标':!allowed.length||allowed.includes(e.major)?'达标':'需复核');
      }else if(level||e.major)add('教育经历',[level,e.major,stage].filter(Boolean).join(' · '),'',e);
    }
    if(job?.intent||analysis.intent?.value==='yes')add('岗位意向',{yes:'已明确',no:'不匹配'}[analysis.intent?.value],job?.intent,analysis.intent,
      {yes:'达标',no:'不达标'}[analysis.intent?.value]||'待核实');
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
