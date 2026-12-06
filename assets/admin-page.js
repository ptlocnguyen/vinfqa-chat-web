import {getSession} from './supabase-auth.js';
import {MODEL_REGISTRY} from './model-registry.mjs';
import {backendStatusLabel,formatWaitElapsed,isBackendWaiting,nextStartupPollMs} from './platform-lifecycle.mjs?v=20261206-2';

const byId=id=>document.getElementById(id);
const status=byId('adminStatus');
const api=window.VINFQA_PUBLIC_CONFIG?.API_BASE_URL;
let wakeBusy=false;
async function wake(modelId){
  if(wakeBusy)return;
  wakeBusy=true;status.textContent='Đang yêu cầu khởi động backend theo thao tác của bạn…';
  try{
    const session=await getSession();
    if(!session?.access_token)throw Error('AUTH_REQUIRED');
    const response=await fetch(`${api.replace(/\/$/,'')}/admin/backend/wake`,{
      method:'POST',headers:{Authorization:`Bearer ${session.access_token}`,'Content-Type':'application/json'},
      body:JSON.stringify({model_id:modelId}),signal:AbortSignal.timeout(15000),
    });
    if(!response.ok)throw Error('WAKE_UNAVAILABLE');
    const data=await response.json();
    if(data.model_id!==modelId||!['Sleeping','WakeRequested','Starting','Ready','Unavailable','NOT_VERIFIED'].includes(data.backend?.status))throw Error('WAKE_CONTRACT');
    status.textContent=`${MODEL_REGISTRY[modelId].shortName}: ${backendStatusLabel(data.backend.status,data.backend.reason)}. Không có inference nào được gửi.`;
    // Explicit request only; shared bounded backoff reads status and never calls inference.
    let attempt=0;
    while(isBackendWaiting(data.backend.status)){
      const delay=nextStartupPollMs(data.backend.status,attempt++);if(delay===null)break;
      await new Promise(resolve=>setTimeout(resolve,delay));
      const check=await fetch(`${api.replace(/\/$/,'')}/backend-status?model_id=${encodeURIComponent(modelId)}`,{cache:'no-store',signal:AbortSignal.timeout(12000)});
      if(!check.ok)break;
      const result=await check.json();
      if(result.model_id!==modelId)break;
      data.backend=result.backend;
      const elapsed=data.backend?.wake_requested_at?` · đã chờ ${formatWaitElapsed(data.backend.wake_requested_at)}`:'';
      status.textContent=`${MODEL_REGISTRY[modelId].shortName}: ${backendStatusLabel(data.backend?.status,data.backend?.reason)}${elapsed}. Không có inference nào được gửi.`;
    }
    await refresh();
  }catch{status.textContent='Chưa xác minh được yêu cầu khởi động. Không tự gửi lại.';}
  finally{wakeBusy=false;}
}
async function restartSpace(modelId){
  if(wakeBusy||!confirm(`Restart Space ${modelId==='s3-v04-4b'?'SSRC v04':'Extended'}? Chỉ tiếp tục khi runtime đang ngủ hoặc báo lỗi và không có inference chạy.`))return;
  wakeBusy=true;status.textContent='Đang yêu cầu Hugging Face restart Space qua quyền Admin…';
  try{
    const session=await getSession();if(!session?.access_token)throw Error('AUTH_REQUIRED');
    const response=await fetch(`${api.replace(/\/$/,'')}/admin/backend/restart`,{method:'POST',headers:{Authorization:`Bearer ${session.access_token}`,'Content-Type':'application/json'},body:JSON.stringify({model_id:modelId}),signal:AbortSignal.timeout(20000)});
    const data=await response.json();
    if(!response.ok||data.model_id!==modelId)throw Error(data.code||'RESTART_FAILED');
    status.textContent=`${MODEL_REGISTRY[modelId].shortName}: yêu cầu restart đã được chấp nhận. Không có inference nào được gửi.`;
    await refresh();
  }catch(error){status.textContent=error.message==='SPACE_RESTART_NOT_CONFIGURED'?'Restart qua Gateway chưa được cấu hình; dùng quyền chủ sở hữu trong Hugging Face Space settings.':'Không xác minh được restart. Kiểm tra Admin overview và trạng thái Space; không gửi inference tự động.';}
  finally{wakeBusy=false;}
}
async function verifyReadiness(modelId){
  status.textContent=`Đang kiểm tra endpoint của ${MODEL_REGISTRY[modelId].shortName}; không gửi inference…`;
  try{
    const response=await fetch(`${api.replace(/\/$/,'')}/backend-status?model_id=${encodeURIComponent(modelId)}&verify=1`,{cache:'no-store',signal:AbortSignal.timeout(12000)});
    const data=await response.json();if(!response.ok||data.model_id!==modelId)throw Error('READINESS_CONTRACT');
    status.textContent=`${MODEL_REGISTRY[modelId].shortName}: ${backendStatusLabel(data.backend?.status,data.backend?.reason)} · kiểm tra ${data.backend?.checked_at||'NOT_VERIFIED'}. Không gửi inference.`;
    await refresh();
  }catch{status.textContent='Không kiểm tra được endpoint. Không có inference nào được gửi.';}
}
async function refresh(){
  const session=await getSession();
  if(!session?.access_token){status.textContent='Cần đăng nhập để kiểm tra quyền Admin.';byId('adminSignIn').hidden=false;byId('adminContent').hidden=true;return;}
  byId('adminSignIn').hidden=true;
  if(!api){status.textContent='Chưa cấu hình Gateway.';return;}
  status.textContent='Đang đọc trạng thái vận hành…';
  try{
    const response=await fetch(`${api.replace(/\/$/,'')}/admin/overview`,{
      headers:{Authorization:`Bearer ${session.access_token}`},cache:'no-store',signal:AbortSignal.timeout(15000),
    });
    if(response.status===403){status.textContent='Tài khoản này không có quyền Admin.';byId('adminContent').hidden=true;return;}
    if(response.status===401){status.textContent='Phiên đăng nhập hết hạn. Hãy đăng nhập lại.';byId('adminContent').hidden=true;return;}
    if(!response.ok)throw Error('ADMIN_UNAVAILABLE');
    const data=await response.json();
    if(data.status!=='OK')throw Error('ADMIN_CONTRACT');
    byId('adminGateway').textContent=`Gateway: ${data.gateway_status}`;
    const quota=data.quota||{};
    byId('adminQuota').textContent=quota.status==='available'&&Number.isFinite(quota.remaining_seconds)
      ? `ZeroGPU: ${quota.remaining_seconds} / ${quota.total_seconds ?? '—'} giây` : `ZeroGPU: ${quota.status||'chưa xác minh'}`;
    byId('adminQuotaChecked').textContent=`Quota kiểm tra: ${quota.checked_at||'NOT_VERIFIED'}`;
    byId('adminChecked').textContent=data.checked_at||'—';
    const drain=data.inference_drain||{};
    const active=drain.active_leases;
    const drainTime=typeof drain.lease_expires_at==='string'?' · lease đến '+drain.lease_expires_at:'';
    byId('adminDrain').textContent=drain.status==='DRAINED'&&active===0
      ? 'Inference drain: DRAINED · 0 active leases'
      : drain.status==='DRAINING'&&Number.isInteger(active)&&active>0
        ? 'Inference drain: DRAINING · '+active+' active lease(s)'+drainTime
        : 'Inference drain: NOT_VERIFIED';
    const list=byId('adminBackends');list.replaceChildren();
    const rows=Object.entries(data.backends||{}).filter(([id])=>MODEL_REGISTRY[id]);
    for(const spaceId of ['v04','extended']){
      const members=rows.filter(([id,backend])=>backend?.space_id===spaceId||(!backend?.space_id&&(spaceId==='v04'?id==='s3-v04-4b':id!=='s3-v04-4b')));
      if(!members.length)continue;
      const physical=members.find(([id])=>id===(spaceId==='v04'?'s3-v04-4b':'s3-extended-4b'))?.[1]||members[0][1];
      const card=document.createElement('section');card.className='admin-space-status';
      const heading=document.createElement('h3');heading.textContent=`Space ${spaceId==='v04'?'SSRC v04':'Extended'} · ${physical?.space_status||backendStatusLabel(physical?.status,physical?.reason)}`;card.append(heading);
      const meta=document.createElement('p');
      const checked=physical?.checked_at||'NOT_VERIFIED';
      const elapsed=physical?.wake_requested_at?` · khởi động đã chờ ${formatWaitElapsed(physical.wake_requested_at)}`:'';
      meta.textContent=`Runtime ${physical?.space_stage||'chưa xác minh'} · kiểm tra ${checked}${elapsed}${physical?.reason?` · ${physical.reason}`:''}`;card.append(meta);
      const models=document.createElement('ul');
      for(const [id,backend] of members){const item=document.createElement('li');item.append(document.createTextNode(`${MODEL_REGISTRY[id].shortName}: ${backendStatusLabel(backend?.status,backend?.reason)} · endpoint ${backend?.model_status||backend?.status||'NOT_VERIFIED'}`));if(physical?.space_status==='Running'&&backend?.status==='NOT_VERIFIED'){const check=document.createElement('button');check.type='button';check.className='platform-button';check.textContent='Kiểm tra readiness';check.addEventListener('click',()=>void verifyReadiness(id));item.append(document.createElement('br'),check);}models.append(item);}
      card.append(models);
      if(physical?.space_status==='Sleeping'){
        const wakeId=spaceId==='v04'?'s3-v04-4b':'s3-extended-4b';
        const button=document.createElement('button');button.type='button';button.className='platform-button';button.textContent=`Đánh thức Space ${spaceId==='v04'?'SSRC v04':'Extended'}`;
        button.addEventListener('click',()=>wake(wakeId));card.append(button);
      }
      if(physical?.space_status==='Paused'){
        const link=document.createElement('a');link.className='platform-button';link.href=`https://huggingface.co/spaces/ptlocnguyen/${spaceId==='v04'?'s3-qlora-v04-demo':'s3-qlora-v04-extended-demo'}/settings`;link.target='_blank';link.rel='noopener noreferrer';link.textContent='Mở Space settings (chủ sở hữu khởi động thủ công)';card.append(link);
        if(data.deployment?.space_restart_configured){const button=document.createElement('button');button.type='button';button.className='platform-button';button.textContent='Restart Space qua quyền Admin';button.addEventListener('click',()=>void restartSpace(spaceId==='v04'?'s3-v04-4b':'s3-extended-4b'));card.append(button);}
      }
      if(physical?.space_status==='Error'&&data.deployment?.space_restart_configured){const button=document.createElement('button');button.type='button';button.className='platform-button';button.textContent='Restart Space qua quyền Admin';button.addEventListener('click',()=>void restartSpace(spaceId==='v04'?'s3-v04-4b':'s3-extended-4b'));card.append(button);}
      list.append(card);
    }
    const deployment=byId('adminDeployment');deployment.replaceChildren();
    for(const [key,value] of Object.entries(data.deployment||{})){
      if(key==='maintenance'&&value&&typeof value==='object'&&!Array.isArray(value)){
        for(const [model,enabled] of Object.entries(value)){
          const term=document.createElement('dt');term.textContent='maintenance '+model;
          const detail=document.createElement('dd');detail.textContent=enabled===true?'ON':enabled===false?'OFF':'NOT_VERIFIED';
          deployment.append(term,detail);
        }
        continue;
      }
      const term=document.createElement('dt');term.textContent=key.replaceAll('_',' ');
      const detail=document.createElement('dd');detail.textContent=value===null?'NOT_VERIFIED':typeof value==='boolean'?(value?'Bật':'Tắt'):String(value);
      deployment.append(term,detail);
    }
    const registry=byId('adminRegistry');registry.replaceChildren();
    for(const model of data.capabilities?.models||[]){
      if(!MODEL_REGISTRY[model.model_id])continue;
      const p=document.createElement('p');p.textContent=`${MODEL_REGISTRY[model.model_id].shortName}: ${model.enabled?'khả dụng':'tắt'} · ${model.image_min}–${model.image_max} ảnh · ${(model.max_new_tokens||[]).join('/')} tokens`;
      registry.append(p);
    }
    const events=byId('adminEvents');events.replaceChildren();
    if(data.logs?.status==='SANITIZED_DIAGNOSTICS'){
      const entries=Array.isArray(data.logs.events)?data.logs.events:[];
      byId('adminLogs').textContent=entries.length?`${entries.length} sự cố inference gần nhất`:'Chưa ghi nhận lỗi inference trong nhật ký tối giản.';
      for(const event of entries){const p=document.createElement('p');p.textContent=`${event.timestamp||'—'} · ${event.model_id||'—'} · HTTP ${event.http_status||'—'} · ${event.code||'—'} · ${event.request_id||'—'}`;events.append(p);}
    }else byId('adminLogs').textContent='Nhật ký chưa xác minh.';
    byId('adminContent').hidden=false;status.textContent='Đã xác minh quyền Admin tại Gateway.';
  }catch{status.textContent='Không đọc được Admin API. Chưa xác minh trạng thái.';byId('adminContent').hidden=true;}
}
byId('adminRefresh').addEventListener('click',refresh);
refresh();
