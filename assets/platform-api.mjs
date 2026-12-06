export async function gatewayJson(apiBase,path,timeoutMs=12000){
  const response=await fetch(`${apiBase.replace(/\/$/,'')}${path}`,{
    method:'GET',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(timeoutMs),
  });
  const data=await response.json();
  return {response,data};
}

export async function backendStatus(apiBase,modelId,timeoutMs=12000,{verifyEndpoint=false}={}){
  const verify=verifyEndpoint?'&verify=1':'';
  const {response,data}=await gatewayJson(apiBase,`/backend-status?model_id=${encodeURIComponent(modelId)}${verify}`,timeoutMs);
  if(!response.ok||data?.model_id!==modelId)throw Error('BACKEND_STATUS_CONTRACT');
  return data;
}

export async function wakeBackend(apiBase,modelId,turnstileToken){
  if(typeof turnstileToken!=='string'||!turnstileToken)throw Error('TURNSTILE_REQUIRED');
  const body=new FormData();body.set('model_id',modelId);body.set('turnstile',turnstileToken);
  const response=await fetch(`${apiBase.replace(/\/$/,'')}/backend/wake`,{
    method:'POST',body,credentials:'omit',signal:AbortSignal.timeout(20000),
  });
  const payload=await response.json();
  if(!response.ok)throw Error(typeof payload?.code==='string'?payload.code:'BACKEND_WAKE_FAILED');
  if(payload?.status!=='OK'||payload.model_id!==modelId||
      !['Sleeping','WakeRequested','Starting','Ready','Unavailable','NOT_VERIFIED'].includes(payload.backend?.status))
    throw Error('BACKEND_WAKE_CONTRACT');
  return payload.backend;
}
