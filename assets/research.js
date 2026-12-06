import {MODEL_REGISTRY,UI_MODEL_IDS} from './model-registry.mjs?v=20261206-3';
import {disambiguateNames,imageSha256} from './image-items.mjs';
import {icon,setIcon} from './lucide-icons.mjs';
import {SAMPLE_IMAGES,SAMPLE_SCENARIOS,compatibleModels,validateResearchTrial,makeResearchForm,checkedResult,comparisonType,comparisonLabel,researchExport,researchCsv,researchMarkdown} from './research-core.mjs?v=20261206-3';
import {TURNSTILE_LOAD_TIMEOUT_MS,turnstileErrorText,turnstileWidgetOptions} from './turnstile-contract.mjs';
import {gatewayJson,backendStatus,wakeBackend} from './platform-api.mjs?v=20261206-2';
import {backendStatusLabel,canSubmitForBackendVerification,formatWaitElapsed,isBackendWaiting,nextStartupPollMs} from './platform-lifecycle.mjs?v=20261206-2';
import {parseResearchArchive,summarizeResearchArchive} from './research-archive.mjs';

const cfg=window.VINFQA_PUBLIC_CONFIG||{};
const $=selector=>document.querySelector(selector);
const refs={gateway:$('#researchGateway'),backend:$('#researchBackend'),notice:$('#researchNotice'),library:$('#sampleLibrary'),images:$('#researchImages'),imageCount:$('#imageCount'),hashStatus:$('#imageHashStatus'),files:$('#researchFiles'),drop:$('#researchDrop'),trials:$('#researchTrials'),capability:$('#researchCapability'),verify:$('#researchVerify'),widget:$('#researchWidget'),retry:$('#researchRetry'),turnstileStatus:$('#researchTurnstileStatus')};
const state={health:null,images:[],trials:[],scenarioId:null,activeTrialId:null,busy:false,loadingImages:false,turnstileToken:'',widgetId:null,widgetEpoch:0,widgetTheme:'',widgetNeedsReset:false,widgetOpened:false,turnstileTimer:null,backendModelId:null,backendEpoch:0,backendState:'NOT_VERIFIED',backendTimer:null,backendWakeRetryTimer:null,startupPolls:0,wakeBusy:false};
let backendWaitClock=null,backendDisplayDetails={};
const autoVerifyAttempted=new Set();
const apiBase=typeof cfg.API_BASE_URL==='string'?cfg.API_BASE_URL.replace(/\/$/,''):'';
const configured=/^https:\/\//.test(apiBase)&&Boolean(cfg.TURNSTILE_SITE_KEY);
const models=()=>compatibleModels(state.health,state.images.length);
const note=(message,type='info')=>{refs.notice.textContent=message;refs.notice.hidden=!message;refs.notice.dataset.type=type;};
const safeCode=value=>typeof value==='string'&&/^[A-Z0-9_]{2,64}$/.test(value)?value:null;
const escapeAttribute=value=>String(value).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;');
function updateResearchBackendHint(status,details={}){
  state.backendState=status;backendDisplayDetails=details;
  if(backendWaitClock)clearInterval(backendWaitClock);
  const render=()=>renderResearchBackendHint(status,backendDisplayDetails);
  render();
  if(isBackendWaiting(status)&&details.wake_requested_at)backendWaitClock=setInterval(render,1000);
}
function renderResearchBackendHint(status,details={}){
  const hint=$('#researchBackendHint');const button=$('#researchBackendWake');
  hint.hidden=status==='Ready'||(status==='NOT_VERIFIED'&&details.reason==='model_endpoint_not_checked'&&details.space_status==='Running');
  const checked=typeof details.checked_at==='string'&&!Number.isNaN(Date.parse(details.checked_at))
    ?` · kiểm tra ${new Date(details.checked_at).toLocaleTimeString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})}`:'';
  const elapsed=details.wake_requested_at?formatWaitElapsed(details.wake_requested_at):'';
  const wait=elapsed?` Đã chờ ${elapsed}; chưa có ETA.`:'';
  const text=hint.querySelector('span');
  text.textContent=status==='Sleeping'?'Space đang ngủ. Đánh thức trước khi gửi lượt thử.'
    :status==='WakeRequested'&&['wake_response_unverified','wake_request_failed'].includes(details.reason)?`Phản hồi yêu cầu đánh thức chưa xác định; Gateway tiếp tục theo dõi runtime, chưa gửi inference.${wait}`
    :status==='WakeRequested'?`Đã yêu cầu đánh thức; đang xác minh Space.${wait}`
    :status==='Starting'?`Space đang khởi động${details.space_stage?` (${details.space_stage})`:''}; lượt thử chưa được gửi.${wait}`
    :status==='Unavailable'&&details.reason==='startup_timeout'?'Khởi động quá thời gian chờ. Kiểm tra Space rồi thử lại thủ công.'
    :status==='Unavailable'&&details.reason==='space_paused'?'Space đang Pause; chỉ chủ sở hữu có thể tiếp tục runtime.'
    :status==='Unavailable'&&details.reason?.startsWith('wake_')?`Chưa xác nhận được việc đánh thức.${details.wake_retry_at?` Có thể thử lại sau ${new Date(details.wake_retry_at).toLocaleTimeString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})}.`:Number.isFinite(details.wake_retry_after_ms)?` Có thể thử lại sau khoảng ${Math.ceil(details.wake_retry_after_ms/1000)} giây.`:''} Lượt thử chưa được gửi.`
    :status==='Unavailable'?'Backend không khả dụng. Kiểm tra lại sau; lượt thử chưa được gửi.'
    :status==='NOT_VERIFIED'&&details.space_status==='Running'?'Chưa xác minh được trạng thái backend. Vui lòng thử lại sau.'
    :'Chưa xác minh được backend. Gateway sẽ từ chối trước inference nếu endpoint chưa sẵn sàng.';
  text.textContent+=checked;
  const retryable=status==='Sleeping'||(status==='Unavailable'&&['startup_timeout','wake_response_unverified','wake_request_failed','wake_redirect_unverified','wake_http_rejected','wake_cooldown'].includes(details.reason));
  button.hidden=!retryable;button.textContent=status==='Sleeping'?'Đánh thức backend':'Thử lại';
  const retryMs=Number.isFinite(details.wake_retry_after_ms)?Math.max(0,details.wake_retry_after_ms):0;
  button.disabled=retryMs>0;button.title=retryMs?`Thử lại sau khoảng ${Math.ceil(retryMs/1000)} giây`:'';
  clearTimeout(state.backendWakeRetryTimer);
  if(retryMs>0)state.backendWakeRetryTimer=setTimeout(()=>{
    if(button.isConnected&&button.hidden===false){button.disabled=false;button.title='';}
  },retryMs);
}
async function checkBackendStatus(modelId,force=false){
  if(!modelId||!configured){state.backendModelId=null;state.backendEpoch++;updateResearchBackendHint('NOT_VERIFIED');refs.backend.textContent='Backend: chưa xác minh';refs.backend.dataset.state='unknown';return;}
  if(!force&&state.backendModelId===modelId)return;
  if(state.backendModelId!==modelId){clearTimeout(state.backendTimer);state.startupPolls=0;state.backendState='NOT_VERIFIED';}
  state.backendModelId=modelId;const epoch=++state.backendEpoch;
  refs.backend.textContent='Backend: đang kiểm tra';refs.backend.dataset.state='unknown';
  try{
    let data=await backendStatus(apiBase,modelId,12000);
    if(epoch!==state.backendEpoch)return;
    let status=['Ready','WakeRequested','Starting','Sleeping','CONFIG_MISMATCH','Unavailable'].includes(data.backend?.status)?data.backend.status:'NOT_VERIFIED';
    if(status==='NOT_VERIFIED'&&data.backend?.reason==='model_endpoint_not_checked'&&data.backend?.space_status==='Running'&&
      !autoVerifyAttempted.has(modelId)){
      autoVerifyAttempted.add(modelId);
      updateResearchBackendHint(status,data.backend);
      refs.backend.textContent='Backend: đang xác minh endpoint';
      try{
        data=await backendStatus(apiBase,modelId,12000,{verifyEndpoint:true});
        status=['Ready','WakeRequested','Starting','Sleeping','CONFIG_MISMATCH','Unavailable'].includes(data.backend?.status)?data.backend.status:'NOT_VERIFIED';
      }catch{
        data={backend:{status:'NOT_VERIFIED',reason:'readiness_check_failed',space_status:'Running',checked_at:new Date().toISOString()}};
        status='NOT_VERIFIED';
      }
      if(epoch!==state.backendEpoch)return;
    }
    updateResearchBackendHint(status,data.backend||{});
    refs.backend.textContent=`Backend ${MODEL_REGISTRY[modelId]?.shortName||modelId}: ${backendStatusLabel(status,data.backend?.reason)}`;
    refs.backend.dataset.state=status.toLowerCase();
    refs.backend.title=data.backend?.checked_at?`Kiểm tra: ${data.backend.checked_at}`:'Chưa xác minh thời điểm kiểm tra';
    const delay=nextStartupPollMs(status,state.startupPolls);
    if(delay){state.startupPolls++;state.backendTimer=setTimeout(()=>void checkBackendStatus(modelId,true),delay);}
    else if(!isBackendWaiting(status))state.startupPolls=0;
  }catch{if(epoch===state.backendEpoch){state.backendState='NOT_VERIFIED';updateResearchBackendHint('NOT_VERIFIED');refs.backend.textContent='Backend: chưa xác minh';refs.backend.dataset.state='unknown';}}
}
async function wakeSelectedBackend(){
  if(state.wakeBusy||state.busy||!configured)return;
  const modelId=(state.trials.find(item=>item.id===state.activeTrialId)||state.trials.at(-1))?.modelId;
  if(!modelId)return;
  if(!state.turnstileToken){note('Xác minh Turnstile để đánh thức backend. Cần xác minh mới trước khi gửi lượt thử.');showVerification();return;}
  state.wakeBusy=true;$('#researchBackendWake').disabled=true;
  const token=state.turnstileToken;consumeVerification();
  try{
    const backend=await wakeBackend(apiBase,modelId,token);
    note(`${backendStatusLabel(backend.status,backend.reason)}. Bộ ảnh và các lượt thử được giữ nguyên; không tự gửi inference.`);
    await checkBackendStatus(modelId,true);
  }catch{await checkBackendStatus(modelId,true);}
  finally{state.wakeBusy=false;renderResearchBackendHint(state.backendState,backendDisplayDetails);}
}

async function loadHealth(){
  if(!configured){refs.gateway.textContent='Chưa cấu hình Gateway';refs.gateway.dataset.state='error';note('Thiếu URL Gateway hoặc Turnstile sitekey công khai.','error');return;}
  try{
    const {response,data:payload}=await gatewayJson(apiBase,'/health',10_000);
    if(!response.ok||payload?.status!=='ready'||!Array.isArray(payload.capabilities?.models))throw Error('Gateway chưa công bố model capabilities.');
    state.health=payload;refs.gateway.textContent='Gateway sẵn sàng';refs.gateway.dataset.state='ready';note('');
  }catch{state.health=null;refs.gateway.textContent='Gateway chưa xác minh';refs.gateway.dataset.state='error';note('Không đọc được capabilities từ Gateway. Lượt thử bị khóa; hãy tải lại khi Gateway sẵn sàng.','error');}
  render();
}

function renderLibrary(){
  refs.library.replaceChildren();
  let group=null,lastCategory=null;
  for(const scenario of SAMPLE_SCENARIOS){
    if(scenario.category!==lastCategory){lastCategory=scenario.category;group=document.createElement('section');group.className='research-library-group';const heading=document.createElement('h3');heading.textContent=lastCategory;group.append(heading);refs.library.append(group);}
    const button=document.createElement('button');button.type='button';button.dataset.scenario=scenario.id;
    const name=document.createElement('strong');name.textContent=scenario.title;
    const category=document.createElement('span');category.className='category';category.textContent=scenario.category;
    const count=document.createElement('span');count.className='sample-count';count.textContent=`${scenario.imageIds.length} ảnh`;
    button.append(name,category,count);button.title=`${scenario.question} · tham chiếu ${scenario.reference}`;
    button.addEventListener('click',()=>void useScenario(scenario));group.append(button);
  }
}

function hasResults(){return state.trials.some(trial=>trial.status!=='NOT_RUN');}
function confirmReplace(){return !hasResults()||confirm('Thay bộ ảnh sẽ xóa kết quả hiện có trong tab. Tiếp tục?');}
function clearImages(images){for(const image of images)if(image.url)URL.revokeObjectURL(image.url);}
async function makeImage(file,source,expectedHash=null){
  if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size<=0||file.size>8*1024*1024)throw Error('Chỉ nhận PNG, JPG hoặc WebP hợp lệ, tối đa 8 MB/ảnh.');
  const bitmap=await createImageBitmap(file);
  try{if(bitmap.width*bitmap.height>12_000_000)throw Error('Ảnh vượt 12 megapixel.');}finally{bitmap.close();}
  const sha256=await imageSha256(file);
  if(expectedHash&&sha256!==expectedHash)throw Error('SHA-256 ảnh mẫu đã thay đổi. Cần kiểm tra lại đáp án tham chiếu trước khi dùng.');
  return {id:crypto.randomUUID(),file,source,sha256,url:URL.createObjectURL(file)};
}
function defaultTrial(question='',reference='',model=models()[0],referenceSource='USER_REVIEW_REQUIRED'){
  return {id:crypto.randomUUID(),comparisonWith:null,modelId:model?.model_id||'',maxNewTokens:model?.max_new_tokens[0]||32,question,reference,referenceSource,answer:'',status:'NOT_RUN',assessment:'NOT_ASSESSED',notes:'',provenance:null,errorCode:null,httpStatus:null,requestId:null,wallSeconds:null,startedAt:null,completedAt:null};
}
function resetResults(){for(const trial of state.trials){Object.assign(trial,{answer:'',status:'NOT_RUN',assessment:'NOT_ASSESSED',notes:'',provenance:null,errorCode:null,httpStatus:null,requestId:null,wallSeconds:null,startedAt:null,completedAt:null});}}
async function useScenario(scenario){
  if(state.busy||state.loadingImages)return;
  if(!confirmReplace())return;
  state.loadingImages=true;refs.hashStatus.textContent='Đang xác minh SHA-256 các ảnh mẫu…';
  const next=[];
  try{
    for(const id of scenario.imageIds){
      const sample=SAMPLE_IMAGES[id];
      const response=await fetch(sample.path,{cache:'no-store'});if(!response.ok)throw Error('Không tải được ảnh mẫu.');
      const blob=await response.blob();const file=new File([blob],`khu-vuc-${id}.png`,{type:'image/png'});
      next.push(await makeImage(file,`sample:${id}`,sample.sha256));
    }
    clearImages(state.images);state.images=next;state.scenarioId=scenario.id;$('#sampleDisclosure').open=false;
    state.trials=[defaultTrial(scenario.question,scenario.reference,compatibleModels(state.health,next.length)[0],'LOCKED_SYNTHETIC')];state.activeTrialId=state.trials[0].id;
    refs.hashStatus.textContent='Ảnh mẫu và đáp án tham chiếu khớp với SHA-256 đã khóa.';note('');render();
  }catch(error){clearImages(next);refs.hashStatus.textContent='Không thể xác minh bộ ảnh mẫu.';note(error.message,'error');}
  finally{state.loadingImages=false;renderImages();renderTrials();}
}
async function useUploadedFiles(fileList){
  if(state.busy||state.loadingImages)return;
  const files=Array.from(fileList||[]);if(!files.length)return;
  if(files.length>4){note('Tối đa bốn ảnh mỗi bộ.','error');return;}
  if(files.reduce((total,file)=>total+file.size,0)>24*1024*1024){note('Tổng dung lượng tối đa là 24 MB.','error');return;}
  if(!confirmReplace())return;
  state.loadingImages=true;refs.hashStatus.textContent='Đang tính SHA-256 và kiểm tra kích thước ảnh…';
  const next=[];
  try{
    for(const file of files){
      const item=await makeImage(file,'uploaded');
      if(next.some(previous=>previous.sha256===item.sha256)&&!confirm(`Ảnh ${file.name} trùng nội dung với ảnh đã chọn. Chọn OK để giữ thêm, Cancel để bỏ qua.`)){URL.revokeObjectURL(item.url);continue;}
      next.push(item);
    }
    if(!next.length)throw Error('Không có ảnh mới được chọn.');
    clearImages(state.images);state.images=disambiguateNames(next);state.scenarioId=null;state.trials=[defaultTrial('', '',compatibleModels(state.health,next.length)[0])];state.activeTrialId=state.trials[0].id;
    refs.hashStatus.textContent='SHA-256 đã tính trong trình duyệt. Nhập đáp án tham chiếu nếu bạn có nguồn kiểm tra.';note('');render();
  }catch(error){clearImages(next);note(error.message,'error');refs.hashStatus.textContent='Bộ ảnh cũ được giữ nguyên.';}
  finally{state.loadingImages=false;refs.files.value='';renderImages();renderTrials();}
}

function renderImages(){
  refs.imageCount.textContent=`${state.images.length} ảnh`;refs.images.replaceChildren();
  state.images.forEach((image,index)=>{
    const row=document.createElement('div');row.className='research-image';
    const preview=document.createElement('img');preview.src=image.url;preview.alt=`Ảnh ${index+1}`;
    const copy=document.createElement('div');copy.className='research-image-copy';
    const title=document.createElement('strong');title.textContent=`${index+1}. ${image.source.startsWith('sample:')?'Khu vực '+image.source.slice(-1).toUpperCase():image.displayName||image.file.name}`;
    const hash=document.createElement('small');hash.textContent=`SHA-256 ${image.sha256.slice(0,16)}… · ${(image.file.size/1024).toFixed(0)} KB`;hash.title=image.sha256;
    copy.append(title,hash);
    const tools=document.createElement('div');tools.className='research-image-tools';
    for(const [label,iconName,fn] of [['Xem ảnh lớn','zoom-in',()=>openImage(index)],['Đưa ảnh lên trước','arrow-up',()=>moveImage(index,-1)],['Đưa ảnh xuống sau','arrow-down',()=>moveImage(index,1)]]){
      const button=document.createElement('button');button.type='button';button.append(icon(iconName));button.title=label;button.setAttribute('aria-label',`${label} ${index+1}`);button.disabled=state.busy||state.loadingImages||(iconName==='arrow-up'&&index===0)||(iconName==='arrow-down'&&index===state.images.length-1);button.onclick=fn;tools.append(button);
    }
    row.append(preview,copy,tools);refs.images.append(row);
  });
}
function moveImage(index,direction){
  if(state.busy||state.loadingImages||hasResults()&&!confirm('Đổi thứ tự ảnh sẽ xóa kết quả hiện có. Tiếp tục?'))return;
  const next=index+direction;if(next<0||next>=state.images.length)return;
  [state.images[index],state.images[next]]=[state.images[next],state.images[index]];
  state.scenarioId=null;resetResults();for(const trial of state.trials){trial.reference='';trial.referenceSource='USER_REVIEW_REQUIRED';}note('Thứ tự ảnh đã đổi. Hãy kiểm tra lại câu hỏi và nhập lại đáp án tham chiếu.');render();
}
function openImage(index){const image=state.images[index];if(!image)return;$('#researchImageTitle').textContent=`Ảnh ${index+1} · ${image.source}`;$('#researchImageLarge').src=image.url;$('#researchImageViewer').showModal();}

function renderTrials(){
  refs.trials.replaceChildren();const choices=models();
  refs.capability.textContent=state.images.length?`${choices.length} model tương thích`:'Chọn ảnh để bắt đầu';
  $('#researchEmpty').hidden=state.images.length>0;
  const base=state.trials.at(-1),selected=choices.find(item=>item.model_id===base?.modelId);
  $('#addVariant').disabled=!state.images.length||!choices.length||state.busy;
  $('#addModel').disabled=!state.images.length||!choices.some(item=>item.model_id!==base?.modelId)||state.busy;
  $('#addToken').disabled=!state.images.length||!selected?.max_new_tokens.some(value=>value!==base?.maxNewTokens)||state.busy;
  $('#addTrialButton').setAttribute('aria-disabled',String(!state.images.length||!choices.length||state.busy));
  const activeTrial=state.trials.find(item=>item.id===state.activeTrialId)||base;
  void checkBackendStatus(activeTrial?.modelId||null);
  for(const trial of state.trials){
    const card=document.createElement('article');card.className='research-trial';card.dataset.trial=trial.id;
    card.addEventListener('focusin',()=>{if(state.activeTrialId!==trial.id){state.activeTrialId=trial.id;verificationMessage(refs.turnstileStatus.textContent);void checkBackendStatus(trial.modelId);}});
    const header=document.createElement('div');header.className='research-trial-head';const name=document.createElement('strong');name.textContent=`Lượt ${state.trials.indexOf(trial)+1}`;const status=document.createElement('span');status.textContent=trial.status==='PASS'?'Hoàn thành':trial.status==='ERROR'?'Có lỗi':trial.status==='RUNNING'?'Đang chạy':'Chưa gửi';header.append(name,status);
    const comparison=document.createElement('div');comparison.className='research-comparison';comparison.textContent=comparisonLabel(comparisonType(trial,state.trials.find(item=>item.id===trial.comparisonWith)));
    const selectors=document.createElement('div');selectors.className='trial-selectors';
    const modelLabel=document.createElement('label');modelLabel.textContent='Model';const modelSelect=document.createElement('select');modelSelect.setAttribute('aria-label','Model cho lượt thử');
    for(const item of choices){const option=document.createElement('option');option.value=item.model_id;option.textContent=`${MODEL_REGISTRY[item.model_id].shortName} · ${MODEL_REGISTRY[item.model_id].backbone}`;modelSelect.append(option);}modelSelect.value=trial.modelId;modelSelect.disabled=state.busy||choices.length===0||trial.status!=='NOT_RUN';modelLabel.append(modelSelect);
    const tokenLabel=document.createElement('label');tokenLabel.textContent='Giới hạn';const tokenSelect=document.createElement('select');tokenSelect.setAttribute('aria-label','Giới hạn token');
    const setTokenOptions=()=>{tokenSelect.replaceChildren();for(const token of choices.find(item=>item.model_id===modelSelect.value)?.max_new_tokens||[]){const option=document.createElement('option');option.value=String(token);option.textContent=`${token} tokens`;tokenSelect.append(option);}tokenSelect.value=String(trial.maxNewTokens);};setTokenOptions();tokenSelect.disabled=state.busy||!tokenSelect.options.length||trial.status!=='NOT_RUN';tokenLabel.append(tokenSelect);selectors.append(modelLabel,tokenLabel);
    modelSelect.onchange=()=>{trial.modelId=modelSelect.value;trial.maxNewTokens=choices.find(item=>item.model_id===trial.modelId)?.max_new_tokens[0]||32;resetTrial(trial);state.activeTrialId=trial.id;state.backendModelId=null;renderTrials();};
    tokenSelect.onchange=()=>{trial.maxNewTokens=Number(tokenSelect.value);resetTrial(trial);renderTrials();};
    const questionLabel=document.createElement('label');questionLabel.textContent='Câu hỏi';const question=document.createElement('textarea');question.maxLength=1000;question.value=trial.question;question.placeholder='Câu hỏi bằng tiếng Việt…';question.disabled=state.busy||trial.status!=='NOT_RUN';question.addEventListener('input',()=>{if(trial.question!==question.value){trial.question=question.value;trial.reference='';trial.referenceSource='USER_REVIEW_REQUIRED';reference.value='';resetTrial(trial);statusLine.textContent='Câu hỏi đã đổi. Cần kiểm tra lại đáp án tham chiếu.';}});questionLabel.append(question);
    const referenceLabel=document.createElement('label');referenceLabel.textContent='Đáp án tham chiếu · do bạn xác minh';const reference=document.createElement('input');reference.maxLength=300;reference.value=trial.reference;reference.placeholder='Chưa có tham chiếu';reference.disabled=state.busy;reference.oninput=()=>{if(trial.reference!==reference.value){trial.reference=reference.value;trial.referenceSource='USER_ENTERED';trial.assessment='NOT_ASSESSED';const assessmentSelect=card.querySelector('.trial-assessment select');if(assessmentSelect)assessmentSelect.value='NOT_ASSESSED';}};referenceLabel.append(reference);
    const toolbar=document.createElement('div');toolbar.className='trial-toolbar';const target=choices.find(item=>item.model_id===trial.modelId);const targetLabel=document.createElement('span');targetLabel.className='trial-target';targetLabel.textContent=target?`Sẽ gửi: ${MODEL_REGISTRY[target.model_id].shortName} · ${trial.maxNewTokens} tokens`: 'Model chưa khả dụng';targetLabel.title=target?.model_id||'';const run=document.createElement('button');run.className='trial-run';run.type='button';run.textContent=trial.status==='NOT_RUN'?'Gửi một lượt':'Đã gửi';run.title=trial.status==='NOT_RUN'?'Gửi đúng một request đến model đang hiển thị cạnh nút':'Lượt đã gửi được giữ nguyên. Dùng Thêm lượt để tiếp tục.';run.disabled=state.busy||state.loadingImages||!target||trial.status!=='NOT_RUN';run.onclick=()=>void runTrial(trial.id);const remove=document.createElement('button');remove.className='trial-remove';remove.type='button';remove.textContent='Xóa lượt';remove.disabled=state.busy;remove.onclick=()=>{if(trial.status!=='NOT_RUN'&&!confirm('Xóa lượt thử và kết quả trong tab?'))return;for(const item of state.trials)if(item.comparisonWith===trial.id)item.comparisonWith=trial.comparisonWith;state.trials=state.trials.filter(item=>item!==trial);if(state.activeTrialId===trial.id)state.activeTrialId=state.trials.at(-1)?.id||null;renderTrials();};toolbar.append(targetLabel,run,remove);
    const statusLine=document.createElement('p');statusLine.className='trial-status';statusLine.dataset.state=trial.status;statusLine.textContent=trial.status==='PASS'?'Gateway đã trả kết quả và provenance hợp lệ.':trial.status==='ERROR'?`Lỗi ${trial.errorCode||'không rõ'} · HTTP ${trial.httpStatus??'—'} · request ${trial.requestId||'—'}`:trial.status==='RUNNING'?'Đang chờ Gateway; không gửi thêm lượt khác.':'Mỗi lần bấm chỉ gửi đúng một request.';
    card.append(header,comparison,selectors,questionLabel,referenceLabel,toolbar,statusLine);
    if(trial.status==='PASS'||trial.status==='ERROR')card.append(resultNode(trial));
    refs.trials.append(card);
  }
}
function resetTrial(trial,clearAssessment=true){Object.assign(trial,{answer:'',status:'NOT_RUN',provenance:null,errorCode:null,httpStatus:null,requestId:null,wallSeconds:null,startedAt:null,completedAt:null});if(clearAssessment){trial.assessment='NOT_ASSESSED';trial.notes='';}}
function resultNode(trial){
  const box=document.createElement('div');box.className='research-result';
  const answer=document.createElement('div');answer.className='answer';answer.textContent=trial.status==='PASS'?trial.answer:'Không có đáp án cho lượt thất bại.';box.append(answer);
  const dl=document.createElement('dl');
  const pairs=[['Model ID',trial.provenance?.model_id||trial.modelId],['Số ảnh',trial.provenance?.image_count??state.images.length],['Latency',trial.provenance?.elapsed_seconds!=null?`${trial.provenance.elapsed_seconds} s backend · ${trial.wallSeconds} s tổng`:`${trial.wallSeconds??'—'} s tổng`],['Token usage',trial.provenance?.output_tokens!=null?`${trial.provenance.output_tokens}/${trial.maxNewTokens}`:'—'],['Xác minh',trial.provenance?.verification_status||'NOT_VERIFIED'],['Request ID',trial.requestId||'—']];
  for(const [label,value] of pairs){const item=document.createElement('div');const dt=document.createElement('dt');dt.textContent=label;const dd=document.createElement('dd');dd.textContent=String(value);item.append(dt,dd);dl.append(item);}box.append(dl);
  if(trial.provenance){const details=document.createElement('details');const summary=document.createElement('summary');summary.textContent='Provenance đầy đủ';const pre=document.createElement('pre');pre.textContent=JSON.stringify(trial.provenance,null,2);details.append(summary,pre);box.append(details);}
  const assessment=document.createElement('div');assessment.className='trial-assessment';const assessLabel=document.createElement('label');assessLabel.textContent='Đánh giá thủ công';const select=document.createElement('select');for(const [value,label] of [['NOT_ASSESSED','Chưa đánh giá'],['CORRECT','Đúng'],['INCORRECT','Sai'],['PARTIAL','Một phần']]){const option=document.createElement('option');option.value=value;option.textContent=label;select.append(option);}select.value=trial.assessment;select.onchange=()=>{trial.assessment=select.value;};assessLabel.append(select);const noteLabel=document.createElement('label');noteLabel.textContent='Ghi chú lỗi';const noteInput=document.createElement('input');noteInput.maxLength=1000;noteInput.placeholder='Ví dụ: sai phép cộng…';noteInput.value=trial.notes;noteInput.oninput=()=>{trial.notes=noteInput.value;};noteLabel.append(noteInput);assessment.append(assessLabel,noteLabel);box.append(assessment);return box;
}
function render(){renderImages();renderTrials();}

function addTrial(kind){
  if(state.busy||!state.images.length){note('Chọn bộ ảnh trước khi tạo lượt thử.','error');return;}
  const available=models();if(!available.length){note('Gateway chưa công bố model tương thích cho bộ ảnh này.','error');return;}
  const base=state.trials.at(-1)||defaultTrial();let selected=available.find(item=>item.model_id===base.modelId)||available[0];let token=base.maxNewTokens;
  if(kind==='model'){
    const other=available.find(item=>item.model_id!==base.modelId);
    if(!other){note('Bộ ảnh này chỉ có một model tương thích. Dùng biến thể câu hỏi để so sánh.');return;}
    selected=other;token=other.max_new_tokens[0];
  }else if(kind==='token'){
    const next=selected.max_new_tokens.find(value=>value!==base.maxNewTokens);
    if(next==null){note(base.modelId===UI_MODEL_IDS.V04?'SSRC v04 chỉ hỗ trợ 32. Hãy thêm Extended 4B bằng “Model tương thích”, rồi so sánh 64/128 trong cùng backend.':'Model này không có mức token khác trong cùng backend.');return;}token=next;
  }
  const trial=defaultTrial(base.question,base.reference,selected,base.referenceSource);trial.maxNewTokens=token;trial.comparisonWith=state.trials.length?base.id:null;state.trials.push(trial);state.activeTrialId=trial.id;note('');renderTrials();trialCardFocus(trial.id);
}
function trialCardFocus(id){refs.trials.querySelector(`[data-trial="${escapeAttribute(id)}"] textarea`)?.focus();}

function verificationMessage(value){
  refs.turnstileStatus.textContent=value;
  const active=state.trials.find(item=>item.id===state.activeTrialId)||state.trials.at(-1);
  const index=active?state.trials.indexOf(active)+1:0;
  const model=active?MODEL_REGISTRY[active.modelId]?.shortName:'';
  const label=state.turnstileToken?'Đã xác minh':active?`Xác minh cho lượt ${index} · ${model}`:'Xác minh cho lượt tiếp theo';
  $('#researchVerificationLabel').replaceChildren(icon(state.turnstileToken?'shield-check':'shield-alert'),document.createTextNode(` ${label}`));
  $('.research-verification').dataset.state=state.turnstileToken?'verified':state.widgetOpened?'open':'idle';
}
function removeWidget(){clearTimeout(state.turnstileTimer);state.widgetEpoch++;if(window.turnstile&&state.widgetId!==null)try{window.turnstile.remove(state.widgetId);}catch{}state.widgetId=null;state.widgetTheme='';refs.widget.replaceChildren();}
function showVerification(){
  state.widgetOpened=true;refs.widget.hidden=false;refs.verify.hidden=true;verificationMessage('Đang tải xác minh…');$('.research-verification').scrollIntoView({block:'center',behavior:'smooth'});
  renderWidget(Date.now());
}
function renderWidget(started){
  if(!state.widgetOpened)return;
  if(state.widgetId!==null){
    if(state.widgetNeedsReset){try{window.turnstile.reset(state.widgetId);state.widgetNeedsReset=false;verificationMessage('Hoàn tất xác minh trong khung bên dưới.');}catch{removeWidget();verificationMessage('Không thể đặt lại widget. Bấm thử xác minh lại.');refs.retry.hidden=false;}}return;
  }
  if(!window.turnstile){if(Date.now()-started>TURNSTILE_LOAD_TIMEOUT_MS){verificationMessage('Không tải được Turnstile. Kiểm tra kết nối rồi thử lại.');refs.retry.hidden=false;return;}state.turnstileTimer=setTimeout(()=>renderWidget(started),300);return;}
  const epoch=++state.widgetEpoch;
  try{
    state.widgetId=window.turnstile.render(refs.widget,turnstileWidgetOptions({
      sitekey:cfg.TURNSTILE_SITE_KEY,theme:document.documentElement.classList.contains('theme-light')?'light':'dark',isCurrent:()=>epoch===state.widgetEpoch,
      onVerified:token=>{state.turnstileToken=token;state.widgetNeedsReset=false;verificationMessage('Đã xác minh cho một lượt gửi.');refs.widget.hidden=true;refs.verify.hidden=false;refs.verify.replaceChildren(icon('shield-check'),document.createTextNode(' Đã xác minh'));refs.retry.hidden=true;if(refs.notice.dataset.type==='error'&&refs.notice.textContent.startsWith('Xác minh Turnstile'))note('');},
      onExpired:()=>{state.turnstileToken='';state.widgetNeedsReset=true;refs.widget.hidden=false;refs.verify.hidden=true;refs.retry.hidden=false;verificationMessage('Xác minh hết hạn. Cần token mới.');},
      onTimeout:()=>{state.turnstileToken='';state.widgetNeedsReset=true;refs.retry.hidden=false;verificationMessage('Xác minh quá thời gian. Bấm thử lại.');},
      onError:code=>{state.turnstileToken='';state.widgetNeedsReset=true;refs.retry.hidden=false;verificationMessage(`${turnstileErrorText(code)} Bấm thử lại.`);},
    }));state.widgetTheme=document.documentElement.classList.contains('theme-light')?'light':'dark';verificationMessage('Hoàn tất xác minh trong khung bên dưới.');
  }catch{verificationMessage('Không tạo được widget Turnstile. Bấm thử lại.');refs.retry.hidden=false;}
}
function retryVerification(){state.turnstileToken='';refs.widget.hidden=false;refs.verify.hidden=true;refs.retry.hidden=true;verificationMessage('Đang tải lại xác minh…');state.widgetNeedsReset=true;renderWidget(Date.now());}
function consumeVerification(){state.turnstileToken='';state.widgetNeedsReset=true;state.widgetOpened=false;refs.widget.hidden=true;refs.verify.hidden=false;refs.verify.textContent='Mở Turnstile';refs.retry.hidden=true;verificationMessage('Token đã dùng cho một lượt. Xác minh lại trước lượt tiếp theo.');}

function errorDescription(code,status){
  if(code==='HF_ZERO_GPU_QUOTA_EXHAUSTED'||code==='HF_QUOTA_EXHAUSTED')return 'Quota ZeroGPU đã hết.';
  if(code==='BACKEND_STARTING'||code==='BACKEND_NOT_READY')return 'Backend đang khởi động. Hãy kiểm tra lại rồi gửi thủ công.';
  if(status===429)return 'Gateway đang bận hoặc chặn gửi liên tục.';
  if(status===403)return 'Turnstile không hợp lệ hoặc đã hết hạn.';
  if(status===504)return 'Backend quá thời gian.';
  return 'Lượt suy luận không hoàn thành.';
}
async function runTrial(id){
  if(state.busy||state.loadingImages)return;
  const trial=state.trials.find(item=>item.id===id);if(!trial)return;
  state.activeTrialId=trial.id;verificationMessage(refs.turnstileStatus.textContent);
  if(trial.status!=='NOT_RUN'){note('Lượt đã chạy được giữ nguyên để so sánh. Hãy tạo biến thể mới nếu muốn gửi lại.');return;}
  const validation=validateResearchTrial(trial,state.images,models());if(validation){note(validation,'error');return;}
  try{
    const stateNow=await backendStatus(apiBase,trial.modelId);
    if(!canSubmitForBackendVerification(stateNow.backend?.status,stateNow.backend)){
      state.backendModelId=null;await checkBackendStatus(trial.modelId,true);
      note(stateNow.backend?.status==='Sleeping'?'Backend đang ngủ. Đánh thức trước, giữ nguyên lượt thử.':'Backend chưa Ready. Giữ nguyên lượt thử và kiểm tra lại trạng thái.','error');return;
    }
  }catch{note('Chưa xác minh được backend. Lượt thử chưa gửi; hãy kiểm tra lại trạng thái.','error');return;}
  if(!state.turnstileToken){note('Xác minh Turnstile trước khi gửi lượt thử.','error');showVerification();return;}
  const packed=makeResearchForm(trial,state.images,state.turnstileToken);if(!packed){note('Không tạo được request hợp lệ.','error');return;}
  consumeVerification();state.busy=true;resetTrial(trial);trial.status='RUNNING';trial.startedAt=new Date().toISOString();renderTrials();note('Đang gửi đúng một request. Không gửi song song hoặc tự thử lại.');
  const begin=performance.now();
  try{
    const response=await fetch(`${apiBase}${packed.endpoint}`,{method:'POST',body:packed.body,signal:AbortSignal.timeout(390_000)});
    trial.httpStatus=response.status;let payload;
    try{payload=await response.json();}catch{throw Error('INVALID_GATEWAY_JSON');}
    const rawRequestId=typeof payload.request_id==='string'?payload.request_id:response.headers.get('X-Request-ID');
    trial.requestId=typeof rawRequestId==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(rawRequestId)?rawRequestId:null;
    if(!response.ok){trial.errorCode=safeCode(payload.code)||`HTTP_${response.status}`;throw Error(errorDescription(trial.errorCode,response.status));}
    const checked=checkedResult(payload,trial,state.images.length);
    if(!checked){trial.errorCode='PROVENANCE_MISMATCH';throw Error('Gateway trả kết quả không khớp model, token hoặc số ảnh.');}
    trial.answer=checked.answer;trial.provenance=checked.provenance;trial.status='PASS';note('Lượt thử hoàn thành. Đánh giá đáp án thủ công trước khi xuất.');
  }catch(error){trial.status='ERROR';trial.errorCode=trial.errorCode||(error?.name==='TimeoutError'?'CLIENT_TIMEOUT':'NETWORK_OR_RESPONSE_ERROR');note(`${error?.message||'Lượt thử thất bại.'} Không tự gửi lại. HTTP ${trial.httpStatus??'—'} · ${trial.errorCode} · request ${trial.requestId||'—'}.`,'error');}
  finally{trial.completedAt=new Date().toISOString();trial.wallSeconds=Number(((performance.now()-begin)/1000).toFixed(3));state.busy=false;renderTrials();dispatchEvent(new Event('vinfqa:inference-finished'));}
}

function download(type){const data=researchExport(state);let content,mime,extension;if(type==='json'){content=JSON.stringify(data,null,2);mime='application/json';extension='json';}else if(type==='csv'){content=researchCsv(data);mime='text/csv;charset=utf-8';extension='csv';}else{content=researchMarkdown(data);mime='text/markdown;charset=utf-8';extension='md';}const blob=new Blob([content],{type:mime});const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download=`vinfqa-research-${new Date().toISOString().slice(0,10)}.${extension}`;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}

const ARCHIVE_KEY='vinfqa.lab.archive.v1';
let archives=[];
try{const saved=JSON.parse(sessionStorage.getItem(ARCHIVE_KEY)||'[]');if(Array.isArray(saved))archives=saved.slice(0,5).filter(item=>item&&typeof item.id==='string'&&typeof item.title==='string'&&item.title.length<=80&&item.report?.format==='vinfqa-lab-archive-v1'&&Array.isArray(item.report.images)&&item.report.images.length<=4&&Array.isArray(item.report.trials)&&item.report.trials.length<=100);}catch{}
const saveArchives=()=>{try{sessionStorage.setItem(ARCHIVE_KEY,JSON.stringify(archives));return true;}catch{return false;}};
function archiveText(parent,tag,value){const node=document.createElement(tag);node.textContent=String(value??'');parent.append(node);return node;}
function previewArchive(entry){
  const panel=$('#labArchivePreview');panel.replaceChildren();panel.hidden=false;
  archiveText(panel,'h3',entry.title);
  const report=entry.report,stats=summarizeResearchArchive(report);
  archiveText(panel,'p',`${report.images.length} ảnh theo manifest · ${stats.total} lượt · ${stats.completed} hoàn thành · ${stats.errors} lỗi · ${stats.assessed} đánh giá thủ công`);
  archiveText(panel,'p',`Đúng ${stats.correct} · Sai ${stats.incorrect} · Một phần ${stats.partial} · Median latency ${stats.median_wall_seconds??'NOT_VERIFIED'} giây`);
  archiveText(panel,'p','Bản ghi client có thể chỉnh sửa; không phải benchmark hay bằng chứng bất biến. Muốn chạy lại phải tải ảnh gốc và xác minh Turnstile mới.');
  const scroll=document.createElement('div');scroll.className='table-scroll';const table=document.createElement('table');
  const head=document.createElement('thead');const row=document.createElement('tr');for(const label of ['Model','Giới hạn','Câu hỏi','Answer','Trạng thái','Đánh giá','Lỗi'])archiveText(row,'th',label);head.append(row);table.append(head);
  const body=document.createElement('tbody');for(const trial of report.trials){const tr=document.createElement('tr');for(const value of [MODEL_REGISTRY[trial.model_id]?.shortName||trial.model_id,trial.max_new_tokens,trial.question,trial.answer,trial.status,trial.assessment,trial.error_code||'—'])archiveText(tr,'td',value);body.append(tr);}table.append(body);scroll.append(table);panel.append(scroll);
  archiveText(panel,'p',`SHA-256 ảnh theo thứ tự: ${report.images.map(item=>item.sha256).join(' · ')||'không có ảnh'}`);
  for(const trial of report.trials){if(trial.provenance){const details=document.createElement('details');const summary=document.createElement('summary');summary.textContent=`Provenance lượt ${trial.id}`;const pre=document.createElement('pre');pre.textContent=JSON.stringify(trial.provenance,null,2);details.append(summary,pre);panel.append(details);}}
}
function renderArchives(){
  const list=$('#labArchiveList');list.replaceChildren();$('#labArchiveCount').textContent=`${archives.length} phiên`;
  for(const entry of archives){
    const row=document.createElement('div');row.className='lab-archive-row';archiveText(row,'strong',entry.title);
    const tools=document.createElement('div');const view=document.createElement('button');view.type='button';view.textContent='Xem';view.onclick=()=>previewArchive(entry);
    const remove=document.createElement('button');remove.type='button';remove.textContent='Bỏ khỏi tab';remove.onclick=()=>{if(!confirm('Bỏ bản ghi này khỏi tab? File JSON đã xuất không bị xóa.'))return;archives=archives.filter(item=>item.id!==entry.id);saveArchives();renderArchives();$('#labArchivePreview').hidden=true;};
    tools.append(view,remove);row.append(tools);list.append(row);
  }
}
function addArchive(report,title){
  if(archives.length>=5){note('Tab đã có 5 bản ghi. Hãy xuất hoặc bỏ một bản ghi trước khi lưu thêm.','error');return;}
  const entry={id:crypto.randomUUID(),title:title.trim().slice(0,80)||`Phiên ${new Date().toLocaleString('vi-VN')}`,report};
  archives.push(entry);
  if(!saveArchives()){archives.pop();note('Không lưu được bản ghi trong tab. Hãy xuất JSON để giữ kết quả.','error');return;}
  renderArchives();previewArchive(entry);note('Đã lưu bản ghi trong tab. Ảnh không được lưu trong archive.');
}
$('#labSaveSession').onclick=()=>{
  if(state.busy||!state.images.length){note('Cần có bộ ảnh và phiên không đang chạy để lưu bản ghi.','error');return;}
  addArchive(parseResearchArchive(JSON.stringify(researchExport(state))),$('#labSessionName').value);
};
$('#labImportTrigger').onclick=()=>$('#labImportFile').click();
$('#labImportFile').onchange=async()=>{
  const file=$('#labImportFile').files?.[0];$('#labImportFile').value='';if(!file)return;
  try{if(file.size>512_000)throw Error('Tệp JSON vượt quá 512 KB.');addArchive(parseResearchArchive(await file.text()),file.name.replace(/\.json$/i,''));}
  catch(error){note(error.message||'Không nhập được phiên thử nghiệm.','error');}
};
$('#labNewSession').onclick=()=>{
  if(state.busy||state.loadingImages)return;
  if((state.images.length||state.trials.length)&&!confirm('Tạo phiên mới sẽ xóa bộ ảnh và lượt thử đang mở trong tab. Hãy lưu bản ghi hoặc xuất trước. Tiếp tục?'))return;
  clearImages(state.images);state.images=[];state.trials=[];state.scenarioId=null;state.activeTrialId=null;state.backendModelId=null;state.backendState='NOT_VERIFIED';
  $('#labSessionName').value='';$('#labArchivePreview').hidden=true;refs.hashStatus.textContent='Chọn bộ ảnh hoặc tình huống mẫu để bắt đầu phiên mới.';render();note('Đã tạo phiên mới trong tab.');
};
renderArchives();

renderLibrary();render();void loadHealth();
const attach=$('#researchAttach');attach.prepend(icon('image-plus'));setIcon($('#researchTheme'),'sun');setIcon($('#researchBackendRefresh'),'refresh-cw');setIcon($('#researchCloseViewer'),'x');
$('#researchVerificationLabel').prepend(icon('shield-alert'));
$('#researchExportButton').prepend(icon('download'));$('#addTrialButton').prepend(icon('plus'));$('#researchHelp summary').prepend(icon('info'));$('#sampleDisclosure summary').prepend(icon('chevron-down'));
$('#researchVerify').prepend(icon('shield-alert'));$('#gpuQuotaRefresh').replaceChildren(icon('refresh-cw'));
const syncThemeIcon=()=>setIcon($('#researchTheme'),document.documentElement.classList.contains('theme-light')?'moon':'sun');
const quotaRoot=$('#gpuQuota');const syncQuotaMini=()=>{const compact=$('#gpuQuotaCompact').textContent.trim();$('#researchQuotaLabel').textContent=`ZeroGPU ${compact==='GPU --'?'--':compact.split('/')[0].trim()}`;$('#researchQuotaFill').style.width=$('#gpuQuotaBar').style.width||'0%';$('#researchQuotaMenu').dataset.state=quotaRoot.dataset.state||'loading';};
new MutationObserver(syncQuotaMini).observe(quotaRoot,{attributes:true,subtree:true,childList:true,characterData:true});syncQuotaMini();
function closeResearchMenus(except=null){for(const menu of [$('#researchQuotaMenu'),$('#researchHelp'),$('#researchExportMenu'),$('#addTrialMenu')])if(menu!==except)menu.open=false;}
document.addEventListener('pointerdown',event=>{for(const menu of [$('#researchQuotaMenu'),$('#researchHelp'),$('#researchExportMenu'),$('#addTrialMenu')])if(menu.open&&!menu.contains(event.target))menu.open=false;});
document.addEventListener('keydown',event=>{if(event.key==='Escape')closeResearchMenus();});
for(const menu of [$('#researchQuotaMenu'),$('#researchHelp'),$('#researchExportMenu'),$('#addTrialMenu')])menu.addEventListener('toggle',()=>{if(menu.open)closeResearchMenus(menu);});
$('#addTrialButton').addEventListener('click',event=>{if(event.currentTarget.getAttribute('aria-disabled')==='true'){event.preventDefault();$('#addTrialMenu').open=false;}});
for(const id of ['addVariant','addModel','addToken','exportResearchJson','exportResearchCsv','exportResearchMarkdown'])$('#'+id).addEventListener('click',()=>closeResearchMenus());
$('#researchBackendRefresh').onclick=()=>void checkBackendStatus((state.trials.find(item=>item.id===state.activeTrialId)||state.trials.at(-1))?.modelId,true);
$('#researchBackendWake').onclick=()=>void wakeSelectedBackend();
$('#researchAttach').onclick=()=>refs.files.click();refs.files.onchange=()=>void useUploadedFiles(refs.files.files);
refs.drop.addEventListener('dragover',event=>{event.preventDefault();refs.drop.classList.add('drag-over');});
refs.drop.addEventListener('dragleave',()=>refs.drop.classList.remove('drag-over'));
refs.drop.addEventListener('drop',event=>{event.preventDefault();refs.drop.classList.remove('drag-over');void useUploadedFiles(event.dataTransfer.files);});
$('#addVariant').onclick=()=>addTrial('variant');$('#addModel').onclick=()=>addTrial('model');$('#addToken').onclick=()=>addTrial('token');
refs.verify.onclick=()=>{if(state.turnstileToken){verificationMessage('Đã xác minh cho một lượt gửi. Chọn lượt thử và bấm Gửi.');return;}showVerification();};
refs.retry.onclick=retryVerification;
$('#exportResearchJson').onclick=()=>download('json');$('#exportResearchCsv').onclick=()=>download('csv');$('#exportResearchMarkdown').onclick=()=>download('markdown');
$('#researchCloseViewer').onclick=()=>$('#researchImageViewer').close();$('#researchImageViewer').onclick=event=>{if(event.target.id==='researchImageViewer')event.target.close();};
$('#researchTheme').onclick=()=>{document.documentElement.classList.toggle('theme-light');const light=document.documentElement.classList.contains('theme-light');syncThemeIcon();try{localStorage.setItem('vinfqa.theme',light?'light':'dark');}catch{}if(!state.turnstileToken&&state.widgetOpened){removeWidget();renderWidget(Date.now());}};
try{if(localStorage.getItem('vinfqa.theme')==='light')document.documentElement.classList.add('theme-light');}catch{}syncThemeIcon();
addEventListener('beforeunload',()=>clearImages(state.images));
