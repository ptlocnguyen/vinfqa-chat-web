import {getSession} from './supabase-auth.js';
import {MODEL_REGISTRY} from './model-registry.mjs';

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
    if(data.model_id!==modelId||!['Sleeping','Starting','Ready','Unavailable','NOT_VERIFIED'].includes(data.backend?.status))throw Error('WAKE_CONTRACT');
    status.textContent=`${MODEL_REGISTRY[modelId].shortName}: ${data.backend.status}. Không có inference nào được gửi.`;
    // Explicit wake only: at most six status reads, then stop. No keep-alive.
    for(let attempt=0;attempt<6&&['Sleeping','Starting'].includes(data.backend.status);attempt++){
      await new Promise(resolve=>setTimeout(resolve,10000));
      const check=await fetch(`${api.replace(/\/$/,'')}/backend-status?model_id=${encodeURIComponent(modelId)}`,{cache:'no-store',signal:AbortSignal.timeout(12000)});
      if(!check.ok)break;
      const result=await check.json();
      if(result.model_id!==modelId)break;
      data.backend=result.backend;
      status.textContent=`${MODEL_REGISTRY[modelId].shortName}: ${data.backend?.status||'NOT_VERIFIED'}. Không có inference nào được gửi.`;
    }
    await refresh();
  }catch{status.textContent='Chưa xác minh được yêu cầu khởi động. Không tự gửi lại.';}
  finally{wakeBusy=false;}
}
async function refresh(){
  const session=await getSession();
  if(!session?.access_token){status.textContent='Cần đăng nhập để kiểm tra quyền Admin.';return;}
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
      ? `ZeroGPU: ${quota.remaining_seconds} giây còn lại` : 'ZeroGPU: chưa xác minh';
    byId('adminChecked').textContent=data.checked_at||'—';
    const list=byId('adminBackends');list.replaceChildren();
    for(const [id,backend] of Object.entries(data.backends||{})){
      if(!MODEL_REGISTRY[id])continue;
      const p=document.createElement('p');p.textContent=`${MODEL_REGISTRY[id].shortName}: ${backend?.status||'NOT_VERIFIED'}`;list.append(p);
      if(backend?.status==='Sleeping'){
        const button=document.createElement('button');button.type='button';button.className='platform-button';
        button.textContent=`Đánh thức ${MODEL_REGISTRY[id].shortName}`;
        button.addEventListener('click',()=>wake(id));list.append(button);
      }
    }
    byId('adminContent').hidden=false;status.textContent='Đã xác minh quyền Admin tại Gateway.';
  }catch{status.textContent='Không đọc được Admin API. Chưa xác minh trạng thái.';byId('adminContent').hidden=true;}
}
byId('adminRefresh').addEventListener('click',refresh);
refresh();
