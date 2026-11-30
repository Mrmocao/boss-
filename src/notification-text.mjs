const TYPE_TEXT={human_handoff:'需要人工处理',model_pending:'模型待处理',draft_ready:'回复草稿已生成',candidate_summary:'候选人摘要已生成',mail_review:'邮件需要人工核对',submission_complete:'问卷和简历已收齐，等待批改',submission_incomplete:'候选人材料尚未齐全',configuration_required:'流程配置待补齐',monitor_attention:'监听需要检查',observer_reset:'页面观察器已重建',send_unknown_recovered:'上次发送结果待核对',authorized_followup_sent:'人工授权回复已送达',automatic_send_confirmed:'自动回复已送达',handoff_auto_resumed:'人工超时回检后已恢复自动处理'};
const REASON_TEXT={salary:'候选人咨询薪资或公司政策',abnormal:'候选人消息需要人工判断',explicit_manual_takeover:'人工已接管该会话',human_activity:'检测到人工操作，暂时让出会话',manual_takeover:'人工已接管该会话',model_requested_handoff:'模型建议转人工',message_window_discontinuity:'消息历史不连续',unknown_message_direction:'消息方向无法确认',unrecognized_outgoing_message:'发现未记录的招聘方消息',ACCOUNT_CHANGED:'招聘账号发生变化',IDENTITY_CHANGED:'候选人身份或岗位发生变化',CONVERSATION_MISMATCH:'会话上下文发生变化',FILE_UPLOAD_UNAVAILABLE:'当前页面没有可核验的文件上传入口',SEND_RECEIPT_UNKNOWN:'发送结果无法确认，禁止自动重试',send_unknown:'发送结果无法确认，禁止自动重试'};
export function notificationText(type,reason){return REASON_TEXT[reason]||TYPE_TEXT[type]||REASON_TEXT[type]||'流程状态发生变化';}
export function describeNotification(n){return {...n,displayType:TYPE_TEXT[n.type]||n.type,displayReason:notificationText(n.type,n.reason)};}

export function handoffReasonText(reason){
 const technical={MODEL_TIMEOUT:'模型判定超时，需核对候选人资料',23:'模型请求超时，需核对候选人资料',MODEL_OUTPUT_INVALID:'模型返回的资料依据未通过校验',MODEL_ANALYSIS_INVALID:'模型返回的资料依据未通过校验',MODEL_HTTP_ERROR:'模型接口请求失败',HUMAN_ACTIVE:'检测到人工正在操作会话'};
 if(Object.hasOwn(technical,reason))return technical[reason];
 if(Object.hasOwn(REASON_TEXT,reason))return REASON_TEXT[reason];
 return reason?String(reason):'会话已转人工，历史记录未保存具体原因';
}
