export async function gatewayJson(apiBase,path,timeoutMs=12000){
  const response=await fetch(`${apiBase.replace(/\/$/,'')}${path}`,{
    method:'GET',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(timeoutMs),
  });
  const data=await response.json();
  return {response,data};
}

export async function backendStatus(apiBase,modelId,timeoutMs=12000){
  const {response,data}=await gatewayJson(apiBase,`/backend-status?model_id=${encodeURIComponent(modelId)}`,timeoutMs);
  if(!response.ok||data?.model_id!==modelId)throw Error('BACKEND_STATUS_CONTRACT');
  return data;
}
