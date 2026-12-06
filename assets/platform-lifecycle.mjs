export const BACKEND_STATES=Object.freeze(['Sleeping','WakeRequested','Starting','Ready','CONFIG_MISMATCH','Unavailable','NOT_VERIFIED']);
const STARTUP_POLL_DELAYS_MS=Object.freeze([5_000,10_000,20_000,30_000,45_000,60_000,60_000,60_000,60_000,60_000,60_000,60_000,60_000,15_000]);
export function nextStartupPollMs(status,attempts){
  return ['WakeRequested','Starting'].includes(status)&&Number.isInteger(attempts)&&attempts>=0
    ?STARTUP_POLL_DELAYS_MS[attempts]??null:null;
}
export function isBackendWaiting(status){return status==='WakeRequested'||status==='Starting';}
export function canSubmitForBackendVerification(status,details){
  return status==='Ready'||(status==='NOT_VERIFIED'&&details?.reason==='model_endpoint_not_checked'&&details?.space_status==='Running');
}
export function backendStatusLabel(status,reason){
  if(status==='WakeRequested'&&reason==='wake_response_unverified')return 'Đang theo dõi sau phản hồi đánh thức chưa rõ';
  if(status==='WakeRequested'&&reason==='wake_request_failed')return 'Đang theo dõi sau khi không nhận được phản hồi đánh thức';
  if(status==='Unavailable'&&reason==='startup_timeout')return 'Khởi động quá thời gian chờ';
  if(status==='Unavailable'&&reason==='space_paused')return 'Space đang Pause';
  if(status==='CONFIG_MISMATCH')return 'Cấu hình mô hình chưa đồng bộ';
  return ({Sleeping:'Đang ngủ',WakeRequested:'Đã yêu cầu đánh thức',Starting:'Đang khởi động',Ready:'Sẵn sàng',Unavailable:'Không khả dụng',NOT_VERIFIED:'Chưa xác minh'})[status]||'Chưa xác minh';
}
export function formatWaitElapsed(startedAt,now=Date.now()){
  const start=Date.parse(startedAt);if(!Number.isFinite(start))return '';
  const seconds=Math.max(0,Math.floor((now-start)/1000));
  return seconds<60?`${seconds} giây`:seconds<3600?`${Math.floor(seconds/60)} phút ${seconds%60} giây`:`${Math.floor(seconds/3600)} giờ ${Math.floor(seconds%3600/60)} phút`;
}
