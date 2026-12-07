import {accountLabel, authConfigured, fetchPrivateImage, getSession, signOut} from './supabase-auth.js';
import {assistantModelLabel,DEFAULT_MAX_NEW_TOKENS,provenanceBranch,provenancePresentation, supportedTokenLimits as readSupportedTokenLimits} from './inference-mode.mjs?v=20261206-3';
import {UI_MODEL_IDS,backendForUiChoice,expectedInferenceMode,MODEL_REGISTRY,modelForSession,uiModelCapabilities,validateImageCount} from './model-registry.mjs?v=20261207-1';
import {conversationMarkdown,exportConversation,safeProvenance} from './conversation-export.mjs?v=20261206-3';
import {icon,setIcon} from './lucide-icons.mjs';
import {disambiguateNames,imageSha256,moveItem,removeItem} from './image-items.mjs';
import {recallQuestion} from './question-recall.mjs';
import {TURNSTILE_LOAD_TIMEOUT_MS,turnstileErrorText,turnstileWidgetOptions} from './turnstile-contract.mjs';
import {gatewayJson,backendStatus,wakeBackend} from './platform-api.mjs?v=20261206-2';
import {backendStatusLabel,canSubmitForBackendVerification,formatWaitElapsed,isBackendWaiting,nextStartupPollMs} from './platform-lifecycle.mjs?v=20261206-2';

const cfg = window.VINFQA_PUBLIC_CONFIG || {};
const $ = (selector) => document.querySelector(selector);
const root = document.documentElement;
// Four M7 images upload sequentially (up to 4 × 45s), then submit (30s) and await SSE (150s).
// Leave room for that 360s upstream ceiling plus gateway/quota overhead.
const INFERENCE_TIMEOUT_MS = 480_000;
const HEALTH_TIMEOUT_MS = 10_000;
const BACKEND_STATUS_TIMEOUT_MS = 15_000;
const HEALTH_RETRY_DELAYS_MS = [3_000,10_000,30_000];
const MAX_SESSIONS = 10;
const state = {
  sessions: [], active: null, busy: false, chatSearch:'', turnstileToken: '', widgetId: null, pendingSend:null,
  configured: /^https:\/\//.test(cfg.API_BASE_URL || '') && Boolean(cfg.TURNSTILE_SITE_KEY), serviceReady: false,
  healthAttempt: 0, healthTimer: null, turnstileStartedAt: 0, turnstileTimer: null,
  turnstileEpoch:0,turnstileTheme:'',turnstileNeedsReset:false,turnstileErrorCode:'',
  backendStatusTimer:null, backendStatusBusy:false, backendStatusQueued:false,backendState:'NOT_VERIFIED',backendDetails:null,backendWaitClock:null,backendWakeRetryTimer:null,startupPolls:0,
  authSession: null,
  persistenceV3:false,
  persistenceV3Write:false,
  supportedTokenLimits: [DEFAULT_MAX_NEW_TOKENS],
  models:uiModelCapabilities(null), imageOperation:0, imageQueue:Promise.resolve(), recallIndex:-1, recallDraft:'', renderedSessionId:null,
};
const refs = {
  sidebar: $('#sidebar'), chatList: $('#chatList'), chatSearch:$('#chatSearch'), empty: $('#emptyState'),
  messages: $('#messages'), question: $('#questionInput'), imageInput: $('#imageInput'),
  imageChip: $('#imageChip'), error: $('#errorNotice'), send: $('#sendButton'),
  turnstile: $('#turnstileBox'), turnstileStatus:$('#turnstileStatus'), proof: $('#proofRow'), status: $('#serviceStatus'), refreshCaptcha: $('#refreshCaptcha'),
  verificationShield: $('#verificationShield'),
  sidebarBackdrop: $('#sidebarBackdrop'), openSidebar: $('#openSidebar'), closeSidebar: $('#closeSidebar'),
  accountLink: $('#accountLink'), accountLabel: $('#accountLabel'), sidebarLogin: $('#sidebarLogin'), sidebarRegister: $('#sidebarRegister'),
  saveImageOption: $('#saveImageOption'), saveImage: $('#saveImage'),
  composer: $('#composer'), attachButton: $('#attachButton'), inputHint: $('.input-hint'), sessionLock: $('#sessionLockState'),
  sampleButton: $('#loadSampleImages'),
  imageViewer: $('#imageViewer'), imageViewerContent: $('#imageViewerContent'), imageViewerMeta: $('#imageViewerMeta'),
  tokenInputs: [...document.querySelectorAll('input[name="max_new_tokens"]')],
  tokenStatus: $('#tokenCapabilityStatus'), composerFootnote: $('#composerFootnote'), composerValidation:$('#composerValidation'),
  modelSelector:$('#modelSelector'),modelStatus:$('#modelCapabilityStatus'),tokenSelector:$('#tokenSelector'),
  activeModelTitle:$('#activeModelTitle'),activeModelVersion:$('#activeModelVersion'),
  backendLifecycleStatus:$('#backendLifecycleStatus'),
};

function setupProgressiveDisclosure(){
  const makeMenu=(className,label,parent,before=null)=>{const details=htmlElement('details',className);const summary=htmlElement('summary','disclosure-trigger',label);summary.append(icon('chevron-down'));const panel=htmlElement('div','disclosure-panel');details.append(summary,panel);parent.insertBefore(details,before);return {details,summary,panel};};
  const topbar=document.querySelector('.topbar');
  const quota=makeMenu('quota-menu','GPU --',topbar,document.querySelector('.gpu-quota-strip'));
  const quotaStrip=$('#gpuQuota');quota.panel.append(quotaStrip);
  quota.summary.setAttribute('title','Mở chi tiết quota ZeroGPU');
  const miniTop=htmlElement('span','mini-quota-top');
  miniTop.append(htmlElement('i','mini-quota-dot'));
  miniTop.append(htmlElement('span','mini-quota-label-desktop','ZeroGPU demo'));
  miniTop.append(htmlElement('span','mini-quota-label-mobile','ZeroGPU'));
  const miniValue=htmlElement('strong','mini-quota-value','--');
  const miniRemaining=htmlElement('strong','mini-quota-remaining','--');
  miniTop.append(miniValue,miniRemaining);
  const miniTrack=htmlElement('span','mini-quota-progress');
  const miniFill=htmlElement('span','mini-quota-fill');miniTrack.append(miniFill);
  quota.summary.replaceChildren(miniTop,miniTrack);
  const syncMiniQuota=()=>{
    const compact=$('#gpuQuotaCompact')?.textContent?.trim()||'--';
    miniValue.textContent=compact;
    miniRemaining.textContent=compact.split('/')[0].trim();
    miniFill.style.width=$('#gpuQuotaBar')?.style.width||'0%';
    quota.details.dataset.state=quotaStrip.dataset.state||'loading';
  };
  const quotaObserver=new MutationObserver(syncMiniQuota);
  quotaObserver.observe(quotaStrip,{attributes:true,subtree:true,childList:true,characterData:true});
  syncMiniQuota();
  const status=makeMenu('system-menu','Trạng thái',topbar,document.querySelector('.topbar-actions'));
  status.summary.prepend(htmlElement('i','status-dot'));
  status.panel.append(refs.status,refs.backendLifecycleStatus);
  const statusCheck=htmlElement('button','system-check-button','Kiểm tra lại backend');
  statusCheck.id='backendStatusCheck';statusCheck.type='button';
  statusCheck.addEventListener('click',()=>void checkBackendFromMenu());
  const statusCheckResult=htmlElement('small','system-check-result');
  statusCheckResult.id='backendStatusCheckResult';statusCheckResult.hidden=true;
  statusCheckResult.setAttribute('role','status');
  status.panel.append(statusCheck,statusCheckResult);
  refs.backendLifecycleStatus.classList.add('system-backend-status');
  const actions=document.querySelector('.topbar-actions');
  const account=makeMenu('account-menu','Tài khoản',actions,null);
  account.summary.setAttribute('aria-label','Tài khoản');
  const accountStatus=htmlElement('div','account-status');accountStatus.id='accountStatus';
  account.panel.append(accountStatus,refs.accountLink,refs.sidebarLogin,refs.sidebarRegister);
  actions.insertBefore($('#themeToggle'),account.details);
  const modelRow=document.querySelector('.model-selector-row');
  const composer=modelRow.parentElement;
  const model=makeMenu('model-menu','Chọn mô hình',composer,modelRow);
  const modelChoices=htmlElement('div','model-choice-list');
  modelChoices.id='modelChoices';
  modelRow.classList.add('model-selector-native');
  model.panel.append(modelChoices,modelRow,refs.tokenStatus);
  const sidebarVerify=document.querySelector('.sidebar-verification');
  const composerBottom=document.querySelector('.composer-bottom');
  composerBottom.querySelector('.left-tools').append(model.details);
  composerBottom.querySelector('.left-tools').append(refs.tokenSelector);
  composerBottom.insertBefore(sidebarVerify,refs.send);
  sidebarVerify.classList.add('inline-verification');
  const placeVerification=()=>{
    if(!sidebarVerify.classList.contains('is-open'))return;
    const anchor=refs.send.getBoundingClientRect();
    if(!refs.send.isConnected||anchor.width===0||anchor.bottom<0||anchor.top>innerHeight){sidebarVerify.classList.remove('is-open');state.pendingSend=null;return;}
    const rect=sidebarVerify.getBoundingClientRect();
    const width=Math.min(rect.width,innerWidth-24);
    const height=rect.height;
    const left=Math.max(12,Math.min(anchor.right-width,innerWidth-width-12));
    const above=anchor.top>=height+12;
    sidebarVerify.style.left=`${left}px`;
    sidebarVerify.style.top=`${above?anchor.top-height-8:Math.min(innerHeight-height-12,anchor.bottom+8)}px`;
  };
  addEventListener('resize',placeVerification);
  addEventListener('scroll',placeVerification,true);
  if(typeof ResizeObserver!=='undefined')new ResizeObserver(placeVerification).observe(sidebarVerify);
  document.addEventListener('pointerdown',event=>{if(sidebarVerify.classList.contains('is-open')&&!sidebarVerify.contains(event.target)&&!refs.send.contains(event.target)){sidebarVerify.classList.remove('is-open');state.pendingSend=null;updateSendState();}});
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&sidebarVerify.classList.contains('is-open')){sidebarVerify.classList.remove('is-open');state.pendingSend=null;updateSendState();refs.send.focus();}});
  const attachmentMenu=makeMenu('attachment-menu','+',document.querySelector('.left-tools'),model.details);
  setIcon(attachmentMenu.summary,'plus');
  attachmentMenu.summary.setAttribute('aria-label','Đính kèm ảnh hoặc chọn ảnh mẫu');
  attachmentMenu.summary.title='Đính kèm ảnh hoặc chọn ảnh mẫu';
  attachmentMenu.panel.append(refs.attachButton,refs.sampleButton,refs.inputHint,refs.saveImageOption);
  setIcon(refs.send,'arrow-up');
  setIcon($('#openSidebar'),'panel-left');setIcon(refs.closeSidebar,'x');
  setIcon($('#gpuQuotaRefresh'),'refresh-cw');
  setIcon($('#themeToggle'),root.classList.contains('theme-light')?'moon':'sun');
  $('#themeToggle').title=root.classList.contains('theme-light')?'Chuyển sang giao diện tối':'Chuyển sang giao diện sáng';
  $('#themeToggle').setAttribute('aria-label',$('#themeToggle').title);
  setIcon($('#aboutToggle'),'info');
  $('#newChat .plus-icon')?.replaceWith(icon('plus'));
  setIcon($('#closeImageViewer'),'x');setIcon($('#closeAbout'),'x');
  const accountSummary=account.summary;accountSummary.prepend(icon('circle-user-round'));
  const sidebarBottom=document.querySelector('.sidebar-bottom');
  const info=makeMenu('help-menu','Trợ giúp & thông tin',sidebarBottom,sidebarBottom.querySelector('.mini-info'));
  info.panel.append(sidebarBottom.querySelector('.mini-info'),sidebarBottom.querySelector('p'),sidebarBottom.querySelector('a'),$('#aboutToggle'));
  for(const menu of document.querySelectorAll('.topbar details, .sidebar-bottom details, .composer details')){
    menu.addEventListener('keydown',event=>{if(event.key==='Escape'&&menu.open){menu.open=false;menu.querySelector('summary')?.focus();}});
    document.addEventListener('pointerdown',event=>{if(menu.open&&!menu.contains(event.target))menu.open=false;});
  }
  for(const menu of [quota.details,status.details,account.details,model.details,attachmentMenu.details]) setupOverlay(menu,menu.querySelector('.disclosure-panel'));
  setupOverlay(info.details,info.panel);
  refs.messages.addEventListener('scroll',()=>{for(const menu of refs.messages.querySelectorAll('.message-actions-menu[open]'))menu.open=false;},{passive:true});
  document.addEventListener('pointerdown',event=>{for(const menu of refs.messages.querySelectorAll('.message-actions-menu[open]'))if(!menu.contains(event.target))menu.open=false;});
}

function setupOverlay(details,panel){
  const hasPopover=typeof panel.showPopover==='function';
  if(hasPopover)panel.setAttribute('popover','manual');
  else panel.classList.add('fallback-overlay');
  const place=()=>{
    if(!details.open)return;
    const anchor=details.querySelector('summary').getBoundingClientRect();
    const rect=panel.getBoundingClientRect();
    const width=Math.min(rect.width,innerWidth-24);
    const above=details.closest('.composer, .sidebar-bottom')!==null;
    panel.style.setProperty('left',`${Math.max(12,Math.min(anchor.left,innerWidth-width-12))}px`,'important');
    panel.style.setProperty('top',`${above?Math.max(12,anchor.top-rect.height-8):Math.min(innerHeight-rect.height-12,anchor.bottom+8)}px`,'important');
  };
  details.addEventListener('toggle',()=>{
    if(details.open){
      if(hasPopover){panel.style.visibility='hidden';panel.showPopover();}
      requestAnimationFrame(()=>{place();panel.style.visibility='';});
    }else if(hasPopover&&panel.matches(':popover-open'))panel.hidePopover();
  });
  if(!details.classList.contains('message-actions-menu'))addEventListener('resize',place);
  if(!details.classList.contains('message-actions-menu')&&typeof ResizeObserver!=='undefined')new ResizeObserver(()=>{if(details.open)requestAnimationFrame(place);}).observe(panel);
  details.addEventListener('vinfqa:overlay-resize',()=>requestAnimationFrame(place));
  details.addEventListener('keydown',event=>{if(event.key==='Escape'&&details.open){details.open=false;details.querySelector('summary')?.focus();}});
}

function renderModelChoices(){
  const list=document.querySelector('#modelChoices');if(!list)return;
  const active=current()?.modelId;
  const choices=state.models.map(model=>({model,name:MODEL_REGISTRY[model.model_id]?.shortName||model.label||model.model_id,
    detail:`${MODEL_REGISTRY[model.model_id]?.backbone||'Backbone'} · ${model.image_min}–${model.image_max} ảnh · ${model.max_new_tokens.join('/')} tokens`}));
  list.replaceChildren(...choices.map(choice=>{
    const button=htmlElement('button','model-choice');button.type='button';button.disabled=!choice.model.enabled;
    const selected=choice.model.model_id===active;
    button.dataset.selected=String(selected);
    button.setAttribute('aria-pressed',String(selected));
    const check=htmlElement('span','model-choice-check');if(selected)check.append(icon('check'));
    button.append(htmlElement('span','model-choice-name',choice.name),check,htmlElement('small','',`${choice.detail} · ${choice.model.enabled?'Khả dụng theo Gateway':'Chưa khả dụng'}`));
    button.onclick=()=>{if(choice.model.enabled&&switchBackend(choice.model.model_id))document.querySelector('.model-menu').open=false;};
    return button;
  }));
  document.querySelector('.model-menu')?.dispatchEvent(new Event('vinfqa:overlay-resize'));
}

const htmlElement = (tag, cls, text) => {
  const element = document.createElement(tag);
  if (cls) element.className = cls;
  if (text !== undefined) element.textContent = text; // Always textContent for user/model text.
  return element;
};
const current = () => state.sessions.find((s) => s.id === state.active);
const sessionLocked = (session) => Boolean(session?.messages?.some((message) => message.role === 'user'));
const imagesOf = (session) => Array.isArray(session?.images) ? session.images : (session?.file ? [{id:session.id,file:session.file,url:session.url}] : []);
const currentModel = () => modelForSession(state.models,current()?.modelId || UI_MODEL_IDS.V04);
const selectedMaxNewTokens = () => {
  const model=currentModel();
  return [UI_MODEL_IDS.V04,UI_MODEL_IDS.EXTENDED].includes(model?.model_id)
    ? Number(refs.tokenInputs.find(input=>input.checked)?.value||DEFAULT_MAX_NEW_TOKENS)
    : Number(model?.max_new_tokens?.[0]||DEFAULT_MAX_NEW_TOKENS);
};
function showError(message = '') {
  refs.error.textContent = message;
  refs.error.hidden = !message;
}
function updateAccountUI() {
  const loggedIn = Boolean(state.authSession);
  const label = loggedIn ? accountLabel(state.authSession) : 'Đăng nhập';
  refs.accountLabel.textContent = label;
  refs.accountLink.href = loggedIn ? '#account' : './login.html';
  refs.accountLink.title = loggedIn ? `${label} · Nhấn để đăng xuất` : 'Đăng nhập';
  refs.accountLink.setAttribute('aria-label',loggedIn ? `Tài khoản ${label}. Nhấn để đăng xuất` : 'Đăng nhập');
  refs.sidebarLogin.textContent = loggedIn ? label : 'Đăng nhập';
  refs.sidebarLogin.href = loggedIn ? '#account' : './login.html';
  refs.sidebarRegister.textContent = loggedIn ? 'Đăng xuất' : 'Đăng ký';
  refs.sidebarRegister.href = loggedIn ? '#logout' : './register.html';
  refs.accountLink.hidden=true;
  refs.sidebarLogin.hidden=loggedIn;
  const accountStatus=$('#accountStatus');
  if(accountStatus){accountStatus.hidden=!loggedIn;accountStatus.textContent=loggedIn?`Tài khoản · ${label}`:'';accountStatus.title=loggedIn?String(state.authSession?.user?.user_metadata?.display_name||state.authSession?.user?.email||label):'';}
  refs.sidebarLogin.prepend(icon('circle-user-round'));
  refs.sidebarRegister.prepend(icon(loggedIn?'log-out':'plus'));
  refs.saveImage.checked = loggedIn && (current()?.imageSavePreference ?? true);
  updateStorageNotice();
}
function updateStorageNotice(){
  const footnote=refs.composerFootnote;
  if(!footnote)return;
  const model=currentModel();const isM7=model?.model_id===UI_MODEL_IDS.M7;const isCombined=MODEL_REGISTRY[model?.model_id]?.endpoint==='/infer-combined';
  const oneImageM7=isM7&&imagesOf(current()).length===1;
  const message=isCombined?'Các lượt Combined chỉ giữ trong tab; không đồng bộ hội thoại hoặc ảnh vào tài khoản.':oneImageM7?'M7 một ảnh hiện chỉ giữ trong tab; chưa đồng bộ hội thoại hoặc ảnh vào tài khoản.':!state.authSession?'Lịch sử chỉ giữ trong tab; ảnh được gửi để suy luận nhưng không lưu vào tài khoản.':isM7?(state.persistenceV3Write?'Lịch sử M7 có thể đồng bộ; bộ ảnh được chọn lưu mặc định khi đăng nhập, bạn có thể bỏ chọn trước khi gửi.':state.persistenceV3?'Lịch sử M7 đã lưu vẫn đọc được; lượt mới chỉ giữ trong tab.':'M7 chỉ giữ hội thoại trong tab, kể cả khi đã đăng nhập; ảnh được gửi để suy luận.'):'Lịch sử 4B có thể đồng bộ; ảnh được chọn lưu riêng tư mặc định khi đăng nhập, bạn có thể bỏ chọn trước khi gửi.';
  footnote.replaceChildren(document.createTextNode(message+' Không gửi dữ liệu cá nhân hoặc nhạy cảm.'));
  if(!state.authSession){footnote.append(' ');const link=htmlElement('a','','Đăng nhập');link.href='./login.html';footnote.append(link);}
}
function releaseSessionImages(sessions = state.sessions) {
  for (const session of sessions) {
    for (const image of imagesOf(session)) if (image.url){URL.revokeObjectURL(image.url);image.url='';}
  }
}
async function hydratePrivateImages(sessions) {
  if (!state.authSession) return;
  const authSession = state.authSession;
  await Promise.allSettled(sessions.map(async (session) => {
    if(session.deletePending){session.imageHydrating=false;return;}
    const attachment = session.messages.find((message) => message.attachmentPath);
    const set=session.imageSet;
    if (!attachment && !set) return;
    const loaded=[];
    try {
      const entries=set ? [...(set.images||[])].sort((a,b)=>a.position-b.position) : [{position:1,storage_path:attachment.attachmentPath}];
      if(set && (set.state!=='ready'||entries.length!==set.expected_count||entries.some((item,index)=>item.position!==index+1)))
        throw Error('Bộ ảnh đã lưu chưa hoàn chỉnh. Chỉ có thể đọc lịch sử.');
      if(set && session.imageRestoreExpected && (session.imageRestoreExpected.length!==entries.length||
        entries.some((item,index)=>item.sha256!==session.imageRestoreExpected[index]?.sha256)))
        throw Error('Manifest bộ ảnh không nhất quán. Chỉ có thể đọc lịch sử.');
      for(const [index,item] of entries.entries()){
        const blob=await fetchPrivateImage(item.storage_path,authSession);
        const extension=item.storage_path.split('.').pop()||'png';
        const file=new File([blob],`Ảnh ${index+1} đã lưu.${extension}`,{type:blob.type});
        const sha256=await imageSha256(file);
        if(set && (sha256!==item.sha256||blob.size!==item.byte_size||blob.type!==item.mime_type))
          throw Error(`Ảnh ${index+1} không khớp manifest. Chỉ có thể đọc lịch sử.`);
        loaded.push({id:crypto.randomUUID(),file,originalName:file.name,displayName:file.name,sha256,url:''});
      }
      if (sessions !== state.sessions || state.authSession?.access_token !== authSession.access_token){
        for(const item of loaded)URL.revokeObjectURL(item.url);return;
      }
      session.images=loaded;
      if(session.id===state.active)for(const item of loaded)item.url=URL.createObjectURL(item.file);
      session.imageStored = true;
      session.imageRestoreExpected=null;
    } catch(error){for(const item of loaded)URL.revokeObjectURL(item.url);session.imageHydrateError=error.message||'Không khôi phục được ảnh riêng tư.';if(set?.state==='ready')session.imageRestoreExpected=null;}
    finally { session.imageHydrating = false; }
  }));
  if (sessions === state.sessions) render();
}
async function logoutAccount() {
  if (!state.authSession || !confirm('Đăng xuất và xóa lịch sử đang hiển thị khỏi tab này?')) return;
  await signOut();
  releaseSessionImages();
  state.authSession = null; state.sessions = []; state.active = null;
  updateAccountUI(); addSession();
}
async function loadRemoteHistory() {
  if (!state.authSession || !state.configured) return false;
  try {
    const response = await fetch(cfg.API_BASE_URL.replace(/\/$/,'') + '/history', {
      headers:{'Authorization':`Bearer ${state.authSession.access_token}`},
      cache:'no-store', signal:AbortSignal.timeout(15_000),
    });
    if (response.status === 401) {
      await signOut(); state.authSession = null; updateAccountUI(); return false;
    }
    const payload = await response.json();
    if (!response.ok || !Array.isArray(payload.conversations)) throw Error(payload.message || 'Chưa tải được lịch sử.');
    state.persistenceV3=payload.persistence_v3===true;
    state.persistenceV3Write=state.persistenceV3&&payload.persistence_v3_write!==false;
    const previousSessions = state.sessions;
    const remoteSessions = payload.conversations.map((conversation) => {
      const messages = Array.isArray(conversation.messages) ? conversation.messages.map((message) => ({
        id:message.id, role:message.role, text:message.content,
        meta:message.role === 'assistant' && message.metadata && typeof message.metadata === 'object' ? message.metadata : null,
        attachmentPath:message.role === 'user' && typeof message.attachment_path === 'string' ? message.attachment_path : '',
        imageManifest:message.role==='user'&&Array.isArray(message.metadata?.image_manifest)?message.metadata.image_manifest:null,
      })) : [];
      const assistantMeta=messages.find(message=>message.role==='assistant'&&message.meta)?.meta;
      const historicalModel=[UI_MODEL_IDS.V04,UI_MODEL_IDS.EXTENDED,UI_MODEL_IDS.M7].includes(conversation.model_id)
        ? conversation.model_id : [UI_MODEL_IDS.V04,UI_MODEL_IDS.EXTENDED,UI_MODEL_IDS.M7].includes(assistantMeta?.model_id)
          ? assistantMeta.model_id : assistantMeta?.inference_mode==='M7_MULTI_IMAGE_DEMO'?UI_MODEL_IDS.M7:
            assistantMeta?.inference_mode==='EXTENDED_DEMO'?UI_MODEL_IDS.EXTENDED:UI_MODEL_IDS.V04;
      const knownModel=[UI_MODEL_IDS.V04,UI_MODEL_IDS.EXTENDED,UI_MODEL_IDS.M7].includes(conversation.model_id)||
        [UI_MODEL_IDS.V04,UI_MODEL_IDS.EXTENDED,UI_MODEL_IDS.M7].includes(assistantMeta?.model_id)||
        ['SSRC_V04','EXTENDED_DEMO','M7_MULTI_IMAGE_DEMO'].includes(assistantMeta?.inference_mode);
      const metadataModel=[UI_MODEL_IDS.V04,UI_MODEL_IDS.EXTENDED,UI_MODEL_IDS.M7].includes(assistantMeta?.model_id)?assistantMeta.model_id:
        assistantMeta?.inference_mode==='M7_MULTI_IMAGE_DEMO'?UI_MODEL_IDS.M7:
          assistantMeta?.inference_mode==='EXTENDED_DEMO'?UI_MODEL_IDS.EXTENDED:
            assistantMeta?.inference_mode==='SSRC_V04'?UI_MODEL_IDS.V04:null;
      messages.forEach((message)=>{message.modelId=historicalModel;});
      const latestAnswer=[...messages].reverse().find(message=>message.role==='assistant');
      if(latestAnswer)latestAnswer.notice=conversation.image_set?.state==='ready'?'Đã đồng bộ · có ảnh đã lưu':
        conversation.image_set?.state==='pending'?'Đã đồng bộ văn bản · ảnh đang lưu dở':
          (conversation.model_id===UI_MODEL_IDS.M7?'Đã đồng bộ · chỉ lưu văn bản':undefined);
      return {
        id:conversation.id, title:conversation.title || 'Cuộc trò chuyện mới', messages,
        images:[],modelId:conversation.model_id||historicalModel,
        maxNewTokens:conversation.max_new_tokens||assistantMeta?.max_new_tokens||32,
        pinned:conversation.pinned===true,titleVersion:conversation.title_version||0,
        imageSet:conversation.image_set||null,
        imageSetId:conversation.image_set?.id||crypto.randomUUID(),
        imageRestoreExpected:conversation.deletion_state==='pending_cleanup'?null:
          (messages.find(message=>Array.isArray(message.imageManifest))?.imageManifest||null),
        remote:true,deletePending:conversation.deletion_state==='pending_cleanup',
        modelUnverified:!knownModel||Boolean(conversation.model_id&&metadataModel&&conversation.model_id!==metadataModel),
        historyPartial:Number.isInteger(conversation.messages_total)&&conversation.messages_total>messages.length,
        imageHydrating:conversation.deletion_state!=='pending_cleanup'&&
          (messages.some((message) => message.attachmentPath)||Boolean(conversation.image_set)),
      };
    });
    releaseSessionImages(previousSessions);
    state.sessions = remoteSessions;
    state.active = state.sessions[0]?.id || null;
    if(remoteSessions.length)void hydratePrivateImages(remoteSessions);
    return state.sessions.length > 0;
  } catch (error) {
    showError(error?.name === 'TimeoutError' ? 'Tải lịch sử tài khoản quá thời gian.' : (error.message || 'Chưa tải được lịch sử tài khoản.'));
    return false;
  }
}
function addSession() {
  state.imageOperation++;
  state.chatSearch='';if(refs.chatSearch)refs.chatSearch.value='';
  const session = { id: crypto.randomUUID(), title: 'Cuộc trò chuyện mới', messages: [], images: [], modelId:UI_MODEL_IDS.V04, maxNewTokens:32, draft:'', imageStored:false, imageSavePreference:Boolean(state.authSession),imageSetId:crypto.randomUUID() };
  state.sessions.unshift(session);
  while (state.sessions.filter(item=>!item.remote).length > MAX_SESSIONS) {
    let oldestLocal=state.sessions.length-1;
    while(state.sessions[oldestLocal].remote)oldestLocal--;
    const [removed] = state.sessions.splice(oldestLocal,1);
    if (removed) releaseSessionImages([removed]);
  }
  state.active = session.id;
  resetRecall();
  render();
  if(state.configured){setBackendLifecycleStatus('NOT_VERIFIED');void checkBackendStatus();}
}
const chatActionMenu=htmlElement('div','chat-action-popover');
chatActionMenu.id='chatActionPopover';chatActionMenu.setAttribute('role','menu');
const chatMenuSupportsPopover=typeof chatActionMenu.showPopover==='function';
if(chatMenuSupportsPopover)chatActionMenu.setAttribute('popover','manual');else chatActionMenu.hidden=true;
document.body.append(chatActionMenu);
let chatMenuTrigger=null;
function closeChatActionMenu(restoreFocus=false){
  if(chatMenuSupportsPopover&&chatActionMenu.matches(':popover-open'))chatActionMenu.hidePopover();
  else if(!chatMenuSupportsPopover)chatActionMenu.hidden=true;
  if(chatMenuTrigger){chatMenuTrigger.setAttribute('aria-expanded','false');if(restoreFocus&&chatMenuTrigger.isConnected)chatMenuTrigger.focus();}
  chatMenuTrigger=null;
}
function positionChatActionMenu(){
  if(!chatMenuTrigger?.isConnected)return;
  const anchor=chatMenuTrigger.getBoundingClientRect(),rect=chatActionMenu.getBoundingClientRect();
  chatActionMenu.style.left=`${Math.max(8,Math.min(anchor.right-rect.width,innerWidth-rect.width-8))}px`;
  chatActionMenu.style.top=`${Math.max(8,Math.min(anchor.bottom+5,innerHeight-rect.height-8))}px`;
}
function openChatActionMenu(session,trigger){
  if(chatMenuTrigger===trigger){closeChatActionMenu(true);return;}
  closeChatActionMenu();chatMenuTrigger=trigger;trigger.setAttribute('aria-expanded','true');chatActionMenu.replaceChildren();
  for(const [label,handler] of [
    ...(!session.deletePending?[[`${session.pinned?'Bỏ ghim':'Ghim'}${session.remote&&!state.persistenceV3?' (chỉ trong tab)':''}`,()=>void setSessionPin(session,!session.pinned)],
      [session.remote&&!state.persistenceV3?'Đổi tên (chỉ trong tab)':'Đổi tên',()=>void renameSession(session)]]:[]),
    [session.remote?'Ẩn khỏi tab · không xóa trên tài khoản':'Xóa khỏi tab',()=>deleteSession(session)],
    ...(session.remote&&state.persistenceV3?[[session.deletePending?'Hoàn tất xóa đang chờ':'Xóa vĩnh viễn khỏi tài khoản',()=>void deleteCloudSession(session)]]:[]),
  ]){
    const button=htmlElement('button','chat-action-option',label);button.type='button';button.setAttribute('role','menuitem');button.disabled=state.busy;
    button.onclick=()=>{closeChatActionMenu();handler();};chatActionMenu.append(button);
  }
  if(chatMenuSupportsPopover)chatActionMenu.showPopover();else chatActionMenu.hidden=false;
  requestAnimationFrame(()=>{positionChatActionMenu();chatActionMenu.querySelector('button')?.focus();});
}
document.addEventListener('pointerdown',event=>{if(chatMenuTrigger&&!chatActionMenu.contains(event.target)&&!chatMenuTrigger.contains(event.target))closeChatActionMenu();});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&chatMenuTrigger){event.preventDefault();closeChatActionMenu(true);}});
refs.chatList.addEventListener('scroll',()=>closeChatActionMenu(),{passive:true});
addEventListener('resize',positionChatActionMenu);
function renderSidebar() {
  closeChatActionMenu();
  hideChatTooltip();
  refs.chatList.replaceChildren();
  const query=state.chatSearch.trim().toLocaleLowerCase('vi-VN');
  const visible=[...state.sessions].sort((a,b)=>Number(Boolean(b.pinned))-Number(Boolean(a.pinned)))
    .filter(session=>!query||session.title.toLocaleLowerCase('vi-VN').includes(query)||session.messages.some(message=>String(message.text??'').toLocaleLowerCase('vi-VN').includes(query)));
  for (const session of visible) {
    const row=htmlElement('div','chat-row');
    const item = htmlElement('button', 'chat-item' + (state.active === session.id ? ' active' : ''));
    item.type = 'button'; item.setAttribute('aria-current', state.active === session.id ? 'page' : 'false');
    const chatIcon=htmlElement('span','chat-icon');chatIcon.append(icon('file-text'));
    item.append(chatIcon, htmlElement('span', 'chat-title', `${session.deletePending?'⏳ ':session.pinned?'◆ ':''}${session.title}`));
    item.onclick = () => { if (!state.busy) { state.imageOperation++;state.active = session.id; resetRecall(); closeSidebar(); render(); setBackendLifecycleStatus('NOT_VERIFIED'); void checkBackendStatus(); } };
    const actions=htmlElement('span','chat-row-actions');
    const menuButton=htmlElement('button','chat-row-action');menuButton.type='button';menuButton.append(icon('ellipsis'));menuButton.title=`Thao tác hội thoại: ${session.title}`;menuButton.setAttribute('aria-label',menuButton.title);menuButton.setAttribute('aria-haspopup','menu');menuButton.setAttribute('aria-expanded','false');menuButton.disabled=state.busy;menuButton.onclick=()=>openChatActionMenu(session,menuButton);actions.append(menuButton);
    row.append(item,actions);refs.chatList.append(row);
  }
  if(!visible.length)refs.chatList.append(htmlElement('p','chat-search-empty','Không tìm thấy phiên phù hợp.'));
}
async function updateCloudSession(session,changes){
  const response=await fetch(`${cfg.API_BASE_URL.replace(/\/$/,'')}/history/${encodeURIComponent(session.id)}`,{
    method:'PATCH',headers:{Authorization:`Bearer ${state.authSession.access_token}`,'Content-Type':'application/json'},
    body:JSON.stringify({expected_version:session.titleVersion,...changes}),signal:AbortSignal.timeout(15_000),
  });
  const result=await response.json();
  if(!response.ok||result.status!=='OK')throw Error(result.message||'Cập nhật hội thoại thất bại.');
  session.title=result.conversation.title;session.pinned=result.conversation.pinned;
  session.titleVersion=result.conversation.title_version;renderSidebar();
}
async function setSessionPin(session,pinned){
  if(state.busy)return;
  if(session.remote&&state.persistenceV3&&state.authSession){
    try{await updateCloudSession(session,{pinned});}catch(error){showError(error.message||'Chưa đồng bộ được trạng thái ghim.');}
  }else{session.pinned=pinned;renderSidebar();}
}
async function renameSession(session){
  if(state.busy)return;
  const value=prompt(session.remote&&state.persistenceV3?'Đổi tên hội thoại trên tài khoản:':'Đổi tên trong tab này:',session.title);
  if(value===null)return;
  const title=value.trim();if(!title||title.length>100){showError('Tên phiên phải dài 1–100 ký tự.');return;}
  if(session.remote&&state.persistenceV3&&state.authSession){
    try{await updateCloudSession(session,{title});}catch(error){showError(error.message||'Chưa đồng bộ được tên hội thoại.');}
  }else{session.title=title;renderSidebar();}
}
async function deleteCloudSession(session){
  if(state.busy||!state.authSession||!state.persistenceV3)return;
  if(!session.deletePending&&!confirm('Xóa vĩnh viễn hội thoại và ảnh đã lưu khỏi tài khoản.'))return;
  try{
    const response=await fetch(`${cfg.API_BASE_URL.replace(/\/$/,'')}/history/${encodeURIComponent(session.id)}`,{
      method:'DELETE',headers:{Authorization:`Bearer ${state.authSession.access_token}`},signal:AbortSignal.timeout(30_000),
    });
    const result=await response.json();
    if(result.status!=='DELETE_COMPLETED'||!response.ok){
      if(result.status==='DELETE_PENDING')session.deletePending=true;
      showError(result.status==='DELETE_PENDING'?'Đã đánh dấu chờ xóa; ảnh chưa được dọn hết. Hãy thử hoàn tất xóa sau.':(result.message||'Xóa hội thoại thất bại.'));
      render();
      return;
    }
    releaseSessionImages([session]);state.sessions=state.sessions.filter(item=>item!==session);
    if(state.active===session.id)state.active=state.sessions[0]?.id||null;
    if(!state.sessions.length)addSession();else render();
  }catch{showError('Chưa xác minh được kết quả xóa. Tải lại lịch sử trước khi thử tiếp.');}
}
function deleteSession(session){
  if(state.busy)return;
  if(!confirm(session.remote?'Ẩn phiên này khỏi tab? Hội thoại trên tài khoản vẫn còn và sẽ xuất hiện lại khi tải trang.':'Xóa cuộc trò chuyện này khỏi tab?'))return;
  if(!state.sessions.includes(session))return;
  releaseSessionImages([session]);state.sessions=state.sessions.filter(item=>item!==session);
  if(state.active===session.id)state.active=state.sessions[0]?.id||null;
  if(!state.sessions.length)addSession();else render();
}
function render() {
  renderSidebar();
  const session = current();
  const sessionChanged=state.renderedSessionId!==state.active;
  if(sessionChanged){
    const previous=state.sessions.find(item=>item.id===state.renderedSessionId);
    if(previous)releaseSessionImages([previous]);
    for(const image of imagesOf(session))if(image.file&&!image.url)image.url=URL.createObjectURL(image.file);
  }
  const followBottom=sessionChanged||refs.messages.scrollHeight-refs.messages.scrollTop-refs.messages.clientHeight<120;
  const previousScrollTop=refs.messages.scrollTop;
  state.renderedSessionId=state.active;
  if(sessionChanged){refs.question.value=session.draft||'';refs.saveImage.checked=Boolean(state.authSession&&session.imageSavePreference);resizeInput();}
  if(session){const token=session.modelId===UI_MODEL_IDS.M7?32:(session.maxNewTokens || (session.modelId===UI_MODEL_IDS.EXTENDED?64:32));const input=refs.tokenInputs.find(item=>Number(item.value)===token);if(input)input.checked=true;}
  refs.empty.hidden = session.messages.length > 0;
  refs.messages.classList.toggle('active', session.messages.length > 0);
  for(const panel of refs.messages.querySelectorAll('.message-actions:popover-open'))panel.hidePopover();
  refs.messages.replaceChildren();
  if(session.historyPartial)refs.messages.append(htmlElement('div','session-image-missing','Chỉ tải 100 tin nhắn gần nhất; hội thoại cũ hơn vẫn ở trên tài khoản.'));
  if (sessionLocked(session)) refs.messages.append(createSessionImageNode(session));
  for (const msg of session.messages) refs.messages.append(createMessageNode(msg));
  syncModelControls();
  updateStorageNotice();
  syncImageChip();
  updateSendState();
  if(followBottom)scrollToBottom();else refs.messages.scrollTop=previousScrollTop;
}
function syncModelControls() {
  const session=current();const model=currentModel();
  for(const option of refs.modelSelector.options){
    const capability=state.models.find(item=>item.model_id===option.value);
    option.disabled=!capability?.enabled;
    option.textContent=capability?.label+(capability?.enabled?'':' — Chưa khả dụng');
  }
  refs.modelSelector.value=model?.model_id || UI_MODEL_IDS.V04;
  const isM7=model?.model_id===UI_MODEL_IDS.M7;
  const isCombined=MODEL_REGISTRY[model?.model_id]?.endpoint==='/infer-combined';
  const isMultiImage=Boolean(model&&model.image_max>1);
  refs.activeModelTitle.textContent='Hỏi đáp infographic';
  refs.activeModelVersion.hidden=true;
  refs.imageInput.multiple=isMultiImage;
  refs.tokenSelector.hidden=![UI_MODEL_IDS.V04,UI_MODEL_IDS.EXTENDED].includes(model?.model_id);
  refs.tokenSelector.disabled=refs.tokenSelector.hidden;
  refs.tokenSelector.classList.toggle('token-selector-disabled',refs.tokenSelector.disabled);
  const isExtended=model?.model_id===UI_MODEL_IDS.EXTENDED;
  refs.modelStatus.textContent=isM7
    ? (model.enabled?'M7 NB136 · 1–4 ảnh · 96 tokens':'M7 đang bị khóa bởi Gateway')
    :isCombined?(model.enabled?`${MODEL_REGISTRY[model.model_id].shortName} · 1–4 ảnh · 96 tokens · chỉ lưu trong tab`:'Model đang bị khóa bởi Gateway')
    :(isExtended?(model.enabled?'Extended 4B · 1 ảnh · 64/128 tokens':'Extended đang bị khóa bởi Gateway'):'SSRC v04 · 1 ảnh · 32 tokens');
  const dropTitle=refs.composer.querySelector('.drop-overlay strong');
  const dropHint=refs.composer.querySelector('.drop-overlay small');
  if(dropTitle)dropTitle.textContent=isMultiImage?`Thả ${model.image_min}–${model.image_max} ảnh theo đúng thứ tự`:'Thả ảnh để bắt đầu phiên';
  if(dropHint)dropHint.textContent=isMultiImage?'PNG, JPG hoặc WebP · tối đa 8 MB/ảnh, 24 MB tổng':'PNG, JPG hoặc WebP · tối đa 8 MB';
  if(session && model)session.modelId=model.model_id;
  const modelSummary=document.querySelector('.model-menu > summary');
  if(modelSummary)modelSummary.replaceChildren(document.createTextNode(`${MODEL_REGISTRY[model?.model_id]?.shortName||'Chọn mô hình'} · ${selectedMaxNewTokens()}`),icon('chevron-down'));
  renderModelChoices();
  renderPromptSuggestions(isMultiImage);
}
function renderPromptSuggestions(isM7){
  const examples=$('#examples');
  const prompts=isM7?[
    ['So sánh số liệu','Đọc và so sánh số liệu giữa các ảnh.'],
    ['Tính chênh lệch','Nêu số liệu ở từng ảnh rồi tính chênh lệch giữa chúng.'],
    ['Tổng hợp nhiều ảnh','Tổng hợp thông tin chính xuất hiện trong các ảnh.'],
    ['Tìm thông tin','Ảnh nào chứa thông tin về nội dung tôi cần tìm?'],
  ]:[
    ['Tóm tắt nội dung','Infographic này nói về chủ đề gì?'],
    ['Đếm thông tin','Có bao nhiêu nội dung được liệt kê trong ảnh?'],
    ['Đọc số liệu','Những số liệu chính trong infographic là gì?'],
    ['Tìm quy định','Các quy định được nêu ở phần nào của infographic?'],
  ];
  examples.replaceChildren(...prompts.map(([title,prompt],index)=>{const button=htmlElement('button');button.type='button';button.dataset.prompt=prompt;button.append(htmlElement('strong','',title),htmlElement('small','',isM7?'Soạn câu hỏi cho bộ ảnh theo thứ tự':'Nắm nhanh thông tin trong một ảnh'));return button;}));
}
function syncTokenControls() {
  const model=currentModel();
  if(![UI_MODEL_IDS.V04,UI_MODEL_IDS.EXTENDED].includes(model?.model_id)){
    refs.tokenStatus.textContent=`${MODEL_REGISTRY[model?.model_id]?.shortName||'Model'} dùng giới hạn cố định ${model?.max_new_tokens?.[0]||'—'} tokens.`;
    return;
  }
  const allowed=state.models.filter(item=>item.enabled&&[UI_MODEL_IDS.V04,UI_MODEL_IDS.EXTENDED].includes(item.model_id)).flatMap(item=>item.max_new_tokens);
  const modelLimits=model?.max_new_tokens||[];
  for (const input of refs.tokenInputs) {
    const value = Number(input.value); const supported = modelLimits.includes(value)&&allowed.includes(value);
    input.disabled = state.busy || !supported;
    input.closest('.token-option').hidden=!modelLimits.includes(value);
    input.title=`${value} tokens · ${supported?'được Gateway hỗ trợ':'chưa khả dụng theo Gateway'}`;
  }
  refs.tokenStatus.textContent=`${MODEL_REGISTRY[model?.model_id]?.shortName||'Model'}: ${modelLimits.join('/')} tokens theo capability Gateway.`;
}
function createSessionImageNode(session) {
  const images=imagesOf(session);
  if (!images.length) {
    const text = session.deletePending?'Hội thoại đang chờ dọn ảnh và xóa vĩnh viễn. Dùng menu ba chấm để hoàn tất.' : session.imageHydrating
      ? 'Đang tải ảnh riêng tư của cuộc trò chuyện…'
      : (session.imageHydrateError|| (session.imageRestoreExpected ? 'Ảnh chưa được lưu. Chọn lại đúng bộ ảnh gốc theo thứ tự để tiếp tục.' : 'Ảnh của cuộc trò chuyện này không được lưu và không có manifest xác minh. Hãy tạo cuộc trò chuyện mới để tiếp tục.'));
    return htmlElement('div','session-image-missing',text);
  }
  const disclosure=htmlElement('details','session-gallery-disclosure');
  const gallerySummary=htmlElement('summary','',`${images.length} ảnh của phiên · Xem ảnh`);
  disclosure.append(gallerySummary);
  disclosure.addEventListener('toggle',()=>{gallerySummary.textContent=disclosure.open?'Thu gọn ảnh':`${images.length} ảnh của phiên · Xem ảnh`;});
  const group=htmlElement('div','session-image-gallery');
  images.forEach((item,index)=>{
    const button = htmlElement('button','session-image-context');
    button.type = 'button'; button.title = `Mở ảnh ${index+1} kích thước lớn`;
    const image = htmlElement('img'); image.src = item.url; image.alt = '';
    const copy = htmlElement('span','session-image-copy');
    copy.append(htmlElement('strong','',`Ảnh ${index+1}: ${item.displayName||item.file.name}`),htmlElement('small','', 'Ảnh cố định · Nhấn để xem lớn'));
    button.append(image,copy,htmlElement('span','session-image-action','Xem ảnh'));
    button.onclick = () => openImageViewer(session,index);group.append(button);
  });disclosure.append(group);return disclosure;
}
function createMessageNode(msg) {
  const wrap = htmlElement('article', `message ${msg.role}`);
  if (msg.role === 'assistant') wrap.append(htmlElement('div', 'bot-avatar', 'V'));
  const content = htmlElement('div', 'message-content');
  if (msg.role === 'assistant') content.append(htmlElement('div', 'msg-label', assistantModelLabel(msg.modelId,msg.meta)));
  content.append(htmlElement('div', 'msg-body', msg.text));
  if (msg.notice) content.append(htmlElement('div', 'message-note', msg.notice));
  if (msg.loading) {
    const wait = htmlElement('div', 'typing');
    wait.append(htmlElement('span', '', 'Đang đợi ZeroGPU và suy luận'));
    const dots = htmlElement('span', 'typing-dots');
    for (let i=0;i<3;i++) dots.append(htmlElement('i'));
    wait.append(dots); content.append(wait);
  }
  if (msg.meta) {
    const pills = htmlElement('div', 'message-meta');
    const meta = msg.meta; const presentation = provenancePresentation(meta);
    const session=current();
    const count=Number.isInteger(meta.image_count)?meta.image_count:imagesOf(session).length;
    const elapsed=typeof meta.elapsed_seconds==='number'?meta.elapsed_seconds.toLocaleString('vi-VN'):'—';
    pills.append(htmlElement('span','meta-summary',`${count||'—'} ảnh · ${elapsed} giây · ${presentation.outputTokens??'—'}/${presentation.limit??'—'} tokens`));
    const verification=htmlElement('span',`provenance-mark ${presentation.verified?'verified':'unverified'}`);verification.append(icon(presentation.verified?'shield-check':'shield-alert'));
    verification.title=presentation.verified?'Provenance đã xác minh theo metadata backend; không xác nhận đáp án đúng.':'NOT_VERIFIED: metadata chưa đủ điều kiện xác minh.';
    verification.setAttribute('aria-label',verification.title);pills.append(verification);
    if(!presentation.verified)pills.append(htmlElement('span','meta-warning','NOT_VERIFIED'));
    if(presentation.truncation)pills.append(htmlElement('span','meta-warning',presentation.truncation));
    content.append(pills);
  }
  if(msg.role==='assistant'&&!msg.loading&&msg.text){
    const toolbar=htmlElement('div','answer-toolbar');
    const copyAnswer=htmlElement('button','copy-answer');copyAnswer.append(icon('copy'),document.createTextNode(' Sao chép'));copyAnswer.type='button';copyAnswer.title='Sao chép câu trả lời';copyAnswer.onclick=()=>copyText(msg.text,copyAnswer);
    toolbar.append(copyAnswer);
    const actions=htmlElement('details','message-actions-menu');
    const actionSummary=htmlElement('summary','icon-btn');actionSummary.append(icon('ellipsis'));actionSummary.setAttribute('aria-label','Thao tác câu trả lời');actionSummary.title='Thao tác câu trả lời';actions.append(actionSummary);
    const actionPanel=htmlElement('div','message-actions');actions.append(actionPanel);
    setupOverlay(actions,actionPanel);
    if(msg.meta){
      const safe=safeProvenance(msg.meta);
      const dialog=htmlElement('dialog','provenance-dialog');
      const header=htmlElement('div','provenance-dialog-header');header.append(htmlElement('strong','', 'Provenance'));
      const close=htmlElement('button','icon-btn');close.append(icon('x'));close.type='button';close.setAttribute('aria-label','Đóng provenance');close.onclick=()=>dialog.close();header.append(close);
      const branch=provenanceBranch(safe);if(branch)dialog.append(htmlElement('p','provenance-branch',`Nhánh: ${branch}`));
      dialog.prepend(header);dialog.append(htmlElement('pre','',JSON.stringify(safe,null,2)));
      content.append(dialog);
      const view=htmlElement('button','text-btn','Xem provenance');view.type='button';view.onclick=()=>{actions.open=false;dialog.showModal();};actionPanel.append(view);
      const copyMeta=htmlElement('button','text-btn','Sao chép provenance');copyMeta.type='button';copyMeta.onclick=()=>copyText(JSON.stringify(safe,null,2),copyMeta);actionPanel.append(copyMeta);
    }
    const json=htmlElement('button','text-btn','Tải JSON');json.type='button';json.onclick=()=>downloadConversation('json');
    const markdown=htmlElement('button','text-btn','Tải Markdown');markdown.type='button';markdown.onclick=()=>downloadConversation('markdown');
    actionPanel.append(json,markdown);toolbar.append(actions);content.append(toolbar);
  }
  wrap.append(content); return wrap;
}
function scrollToBottom() { requestAnimationFrame(() => { refs.messages.scrollTop = refs.messages.scrollHeight; }); }
async function copyText(value,button){try{await navigator.clipboard.writeText(String(value??''));const original=[...button.childNodes].map(node=>node.cloneNode(true));button.textContent='Đã sao chép';setTimeout(()=>{button.replaceChildren(...original);},1600);}catch{showError('Không thể truy cập clipboard. Hãy kiểm tra quyền trình duyệt.');}}
function downloadConversation(format){
  const session=current();if(!session)return;
  const data=exportConversation(session,state.models);
  const content=format==='markdown'?conversationMarkdown(data):JSON.stringify(data,null,2);
  const blob=new Blob([content],{type:format==='markdown'?'text/markdown;charset=utf-8':'application/json;charset=utf-8'});
  const url=URL.createObjectURL(blob);const link=htmlElement('a');link.href=url;link.download=`vinfqa-conversation-${new Date().toISOString().replace(/[:.]/g,'-')}.${format==='markdown'?'md':'json'}`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function openImageViewer(session = current(),index=0) {
  const item=imagesOf(session)[index];if(!item)return;
  refs.imageViewerContent.src = item.url;
  refs.imageViewerMeta.textContent = `Ảnh ${index+1} · ${item.displayName||item.file.name} · ${(item.file.size/1024/1024).toFixed(2)} MB`;
  if (!refs.imageViewer.open) refs.imageViewer.showModal();
}
function syncImageChip() {
  const session = current(); const images=imagesOf(session);const exists = images.length>0; const locked = sessionLocked(session);
  refs.imageChip.hidden = !exists || locked;
  const restoring=locked&&!exists&&Array.isArray(session.imageRestoreExpected);
  refs.attachButton.hidden = locked&&!restoring;
  refs.inputHint.hidden = locked&&!restoring;
  refs.sessionLock.hidden = !locked || !exists;
  const model=currentModel();const isCombined=MODEL_REGISTRY[model?.model_id]?.endpoint==='/infer-combined';
  refs.saveImageOption.hidden = !state.authSession || locked || !exists || isCombined || (model?.model_id===UI_MODEL_IDS.M7&&(!state.persistenceV3Write||images.length===1));
  if(model?.model_id===UI_MODEL_IDS.M7)refs.saveImageOption.title='Lưu riêng tư toàn bộ bộ ảnh M7 đã chọn theo đúng thứ tự.';
  const saveLabel=refs.saveImageOption.querySelector('span');
  if(saveLabel)saveLabel.textContent=model?.model_id===UI_MODEL_IDS.M7?'Lưu toàn bộ bộ ảnh vào tài khoản':'Lưu ảnh để tiếp tục sau';
  refs.composer.classList.toggle('image-locked',locked);
  refs.imageChip.replaceChildren();
  if(!exists||locked)return;
  images.forEach((item,index)=>{
    const card=htmlElement('div','selected-image-card');
    const preview=htmlElement('button','image-chip-preview');preview.type='button';preview.title=`Xem lớn ảnh ${index+1}`;
    const thumbnail=htmlElement('img');thumbnail.src=item.url;thumbnail.alt=`Ảnh ${index+1}`;preview.append(thumbnail);preview.onclick=()=>openImageViewer(session,index);
    const copy=htmlElement('div','image-chip-text');copy.append(htmlElement('span','selected-image-index',`Ảnh ${index+1}`),htmlElement('strong','',item.displayName||item.file.name),htmlElement('small','',`${(item.file.size/1024/1024).toFixed(2)} MB · ${item.file.type.replace('image/','').toUpperCase()}`));
    const actions=htmlElement('div','image-order-actions');
    for(const [name,delta] of [['arrow-up',-1],['arrow-down',1]]){const button=htmlElement('button','');button.append(icon(name));button.type='button';button.title=delta<0?'Chuyển ảnh lên':'Chuyển ảnh xuống';button.setAttribute('aria-label',button.title);button.disabled=index+delta<0||index+delta>=images.length;button.onclick=()=>moveImage(item.id,index+delta);actions.append(button);}
    const remove=htmlElement('button','remove-image');remove.append(icon('x'));remove.type='button';remove.setAttribute('aria-label',`Bỏ ảnh ${index+1}`);remove.onclick=()=>removeSelectedImage(item.id);
    actions.append(remove);card.append(preview,copy,actions);refs.imageChip.append(card);
  });
}
function imageCountGuidance(model,count){
  if(!model)return '';
  if(count<model.image_min)return `${model.label} cần ${model.image_min}–${model.image_max} ảnh. Hãy thêm ${model.image_min-count} ảnh để gửi.`;
  if(count>model.image_max)return `${model.label} nhận tối đa ${model.image_max} ảnh. Hãy bỏ bớt ảnh để gửi.`;
  return '';
}
function updateSendState() {
  if(state.pendingSend&&!pendingSendMatches(state.pendingSend))state.pendingSend=null;
  const session = current();const images=imagesOf(session);const model=currentModel(); const unavailable = session.deletePending || session.modelUnverified || (sessionLocked(session) && !images.length);
  const tokenLimitSupported = Boolean(model?.enabled&&model.max_new_tokens.includes(selectedMaxNewTokens()));
  const imageCountReady=Boolean(model&&validateImageCount(model,images.length));
  const imageHint=imageCountReady?'':imageCountGuidance(model,images.length);
  refs.composerValidation.hidden=!imageHint||(!images.length&&!refs.question.value.trim());
  refs.composerValidation.textContent=refs.composerValidation.hidden?'':imageHint;
  refs.send.disabled = state.busy || Boolean(state.pendingSend) || unavailable || !tokenLimitSupported || !state.configured || !state.serviceReady || !canSubmitForBackendVerification(state.backendState,state.backendDetails) || !refs.question.value.trim();
  refs.send.title = !state.configured ? 'Chưa cấu hình Worker API và Turnstile' : state.pendingSend ? 'Đang xác minh để gửi' : imageHint || (state.turnstileToken ? 'Gửi câu hỏi' : 'Xác minh rồi gửi câu hỏi');
  refs.send.setAttribute('aria-label',refs.send.title);
  refs.question.disabled = state.busy || unavailable;
  refs.question.placeholder = session.deletePending?'Hội thoại đang chờ xóa; không thể gửi thêm':session.modelUnverified?'Model lịch sử chưa xác minh; chỉ có thể đọc':unavailable ? (session.imageRestoreExpected?'Chọn lại đúng bộ ảnh gốc để tiếp tục':'Phiên này không còn ảnh để tiếp tục') : (sessionLocked(session) ? 'Hỏi tiếp về infographic này…' : (model?.image_max>1?`Chọn ${model.image_min}–${model.image_max} ảnh rồi đặt câu hỏi…`:'Chọn một ảnh rồi đặt câu hỏi…'));
  refs.imageInput.disabled = state.busy || (sessionLocked(session)&&!session.imageRestoreExpected);
  refs.sampleButton.disabled=state.busy||sessionLocked(session);
  syncTokenControls();
}
async function checkImage(file) {
  if (!['image/png','image/jpeg','image/webp'].includes(file.type)) throw Error('Chỉ hỗ trợ PNG, JPG hoặc WebP.');
  if (file.size > 8*1024*1024) throw Error('Ảnh vượt quá 8 MB. Vui lòng chọn ảnh nhỏ hơn.');
  const bitmap = await createImageBitmap(file);
  const pixelCount = bitmap.width * bitmap.height; bitmap.close();
  if (pixelCount > 12_000_000) throw Error('Ảnh vượt quá 12 megapixel. Vui lòng giảm kích thước ảnh.');
}
async function chooseFiles(files,{replace=false}={}) {
  const candidates=Array.from(files||[]);if(!candidates.length)return;
  const session=current();const model=currentModel();const operation=state.imageOperation;
  try {
    if (sessionLocked(session)&&!session.imageRestoreExpected) throw Error('Ảnh đã khóa cho phiên này. Hãy tạo cuộc trò chuyện mới để đổi ảnh.');
    if (sessionLocked(session)&&session.imageRestoreExpected){
      const expected=session.imageRestoreExpected;
      if(candidates.length!==expected.length)throw Error(`Cần chọn đủ ${expected.length} ảnh gốc theo đúng thứ tự.`);
      for(const [index,file] of candidates.entries()){
        await checkImage(file);
        if(await imageSha256(file)!==expected[index]?.sha256||file.type!==expected[index]?.mime_type||file.size!==expected[index]?.byte_size)
          throw Error(`Ảnh ${index+1} không khớp manifest đã lưu. Hãy tạo hội thoại mới nếu không còn bộ ảnh gốc.`);
      }
      if(current()!==session||state.imageOperation!==operation)return;
      session.images=disambiguateNames(await Promise.all(candidates.map(async file=>({
        id:crypto.randomUUID(),file,originalName:file.name,sha256:await imageSha256(file),url:URL.createObjectURL(file),
      }))));
      session.imageRestoreExpected=null;session.imageHydrateError='';showError();render();return;
    }
    if(!model)throw Error('Mã mô hình của phiên không còn được hỗ trợ. Hãy tạo cuộc trò chuyện mới.');const existing=imagesOf(session);
    const baseImages=replace||model.image_max===1?[]:existing;
    if(baseImages.length+candidates.length>model.image_max)throw Error(`Mô hình ${model.label} chỉ nhận tối đa ${model.image_max} ảnh.`);
    for(const file of candidates)await checkImage(file);
    const combinedBytes=[...baseImages,...candidates.map(file=>({file}))].reduce((sum,item)=>sum+item.file.size,0);
    if(combinedBytes>24*1024*1024)throw Error('Tổng dung lượng ảnh vượt quá 24 MB. Vui lòng giảm kích thước ảnh.');
    const selected=[...baseImages];
    for(const file of candidates){
      const sha256=await imageSha256(file);
      if(selected.some(item=>item.sha256===sha256)&&!confirm(`Ảnh ${file.name} trùng nội dung với ảnh đã chọn. Chọn OK để giữ thêm, Cancel để bỏ qua.`))continue;
      selected.push({id:crypto.randomUUID(),file,originalName:file.name,sha256});
    }
    if(current()!==session||currentModel()?.model_id!==model.model_id||state.imageOperation!==operation||sessionLocked(session))return;
    if(selected.length>model.image_max)throw Error(`Mô hình ${model.label} chỉ nhận tối đa ${model.image_max} ảnh.`);
    const combined=disambiguateNames(selected.map(item=>item.url?item:{...item,url:URL.createObjectURL(item.file)}));
    if(replace||model.image_max===1)for(const item of existing)if(item.url)URL.revokeObjectURL(item.url);
    session.images=combined;
    showError(); syncImageChip(); updateSendState();
  } catch (error) { showError(error.message || 'Không đọc được ảnh.'); }
}
function queueChooseFiles(files,options){
  const sessionId=state.active;const snapshot=Array.from(files||[]);
  const job=state.imageQueue.then(()=>sessionId===state.active?chooseFiles(snapshot,options):undefined);
  state.imageQueue=job.catch(()=>{});return job;
}
function moveImage(id,to){const session=current();if(sessionLocked(session))return;state.imageOperation++;session.images=disambiguateNames(moveItem(imagesOf(session),id,to));syncImageChip();}
function removeSelectedImage(id){const session=current();if(sessionLocked(session))return;state.imageOperation++;const images=imagesOf(session);const removed=images.find(item=>item.id===id);if(removed?.url)URL.revokeObjectURL(removed.url);session.images=disambiguateNames(removeItem(images,id));syncImageChip();updateSendState();updateStorageNotice();}
function resetChallenge() {
  state.turnstileToken = '';
  state.pendingSend=null;
  state.turnstileNeedsReset=true;
  setProofState('idle');
  updateSendState();
}
function turnstileStatusText(value){
  if(value==='verified')return 'Đã xác minh cho lượt gửi tiếp theo.';
  if(value==='idle')return 'Mở xác minh để tải widget.';
  if(value==='loading')return state.widgetId===null?'Đang tải khung xác minh…':'Hoàn tất xác minh trong khung bên dưới.';
  if(value==='expired')return 'Xác minh đã hết hạn. Nhấn thử lại để lấy lượt xác minh mới.';
  if(value==='timeout')return 'Xác minh quá thời gian. Nhấn thử lại.';
  if(value==='unavailable')return 'Không tải được Turnstile. Kiểm tra kết nối hoặc trình chặn nội dung rồi thử lại.';
  if(value==='error')return turnstileErrorText(state.turnstileErrorCode);
  return 'Chưa xác minh được.';
}
function setProofState(value) {
  if(['error','expired','timeout','unavailable'].includes(value))state.pendingSend=null;
  refs.proof.dataset.state = value;
  const verificationPanel=document.querySelector('.inline-verification');
  if(verificationPanel)verificationPanel.dataset.state=value;
  refs.turnstileStatus.textContent=turnstileStatusText(value);
  refs.turnstileStatus.hidden=value==='verified';
  refs.refreshCaptcha.hidden=!['error','expired','timeout','unavailable'].includes(value);
  setIcon(refs.verificationShield,value === 'verified' ? 'shield-check' : 'shield-alert');
  if(value==='verified')verificationPanel?.classList.remove('is-open');
}
function pendingSendMatches(pending){
  return pending?.sessionId===state.active && pending.modelId===currentModel()?.model_id &&
    pending.question===refs.question.value.trim() && pending.maxNewTokens===selectedMaxNewTokens() &&
    pending.imageIds.join(',')===imagesOf(current()).map(item=>item.id).join(',');
}
function openVerification(){
  const panel=document.querySelector('.inline-verification');
  if(!panel)return;
  panel.classList.add('is-open');
  refs.proof.focus({preventScroll:true});
  if(['error','expired','timeout','unavailable'].includes(refs.proof.dataset.state))retryTurnstile();
  else{
    state.turnstileStartedAt=Date.now();
    if(refs.proof.dataset.state==='idle')setProofState('loading');
    requestAnimationFrame(renderTurnstileWidget);
  }
}
function submitOrVerify(){
  if(state.pendingSend||refs.send.disabled)return;
  const session=current();const model=currentModel();
  if(!validateImageCount(model,imagesOf(session).length)){showError(imageCountGuidance(model,imagesOf(session).length));return;}
  if(state.turnstileToken){void send();return;}
  state.pendingSend={sessionId:state.active,modelId:model.model_id,question:refs.question.value.trim(),
    maxNewTokens:selectedMaxNewTokens(),imageIds:imagesOf(session).map(item=>item.id)};
  updateSendState();openVerification();
}
function retryLabel(value) {
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) return '';
  if (seconds < 60) return ` Có thể thử lại sau khoảng ${Math.ceil(seconds)} giây.`;
  return ` Có thể thử lại sau khoảng ${Math.ceil(seconds/60)} phút.`;
}
async function send() {
  const session = current(); const question = refs.question.value.trim();const images=imagesOf(session);const model=currentModel();
  if(session?.deletePending){showError('Hội thoại đang chờ xóa; không thể gửi thêm.');return;}
  if(session?.modelUnverified){showError('Model lịch sử chưa xác minh; hãy tạo hội thoại mới.');return;}
  if(!model){showError('Mã mô hình của phiên không còn được hỗ trợ. Hãy tạo cuộc trò chuyện mới.');return;}
  if (!state.configured || state.busy || !canSubmitForBackendVerification(state.backendState,state.backendDetails) || !validateImageCount(model,images.length) || !question || !state.turnstileToken) return;
  const isFirstTurn = !sessionLocked(session);
  const maxNewTokens = selectedMaxNewTokens();
  if (!model.enabled||!model.max_new_tokens.includes(maxNewTokens)) {
    showError('Mức token đã chọn chưa được backend hỗ trợ.'); return;
  }
  state.busy=true;updateSendState();
  let sessionExpired = false;
  if (state.authSession) {
    try{state.authSession = await getSession();}
    catch{state.busy=false;updateSendState();showError('Chưa kiểm tra được phiên đăng nhập. Vui lòng thử gửi lại thủ công.');return;}
    updateAccountUI();
    sessionExpired = !state.authSession;
  }
  if (isFirstTurn) session.imageSavePreference = Boolean(state.authSession && refs.saveImage.checked);
  const isCombined=MODEL_REGISTRY[model.model_id]?.endpoint==='/infer-combined';
  const saveImageRequested = Boolean(!isCombined&&!(model.model_id===UI_MODEL_IDS.M7&&images.length===1)&&state.authSession && session.imageSavePreference && !session.imageStored &&
    (model.model_id!==UI_MODEL_IDS.M7||state.persistenceV3Write));
  showError(sessionExpired ? 'Phiên đăng nhập đã hết hạn. Lượt này sẽ không được đồng bộ vào tài khoản.' : '');
  if (!session.messages.length) session.title = question.length > 37 ? question.slice(0,37) + '…' : question;
  const userMessage = {id:crypto.randomUUID(),role:'user',text:question,createdAt:new Date().toISOString(),modelId:model.model_id};
  session.messages.push(userMessage);
  const assistant = {id: crypto.randomUUID(), role: 'assistant', text: '', loading: true,createdAt:null,modelId:model.model_id};
  session.messages.push(assistant); refs.question.value = '';session.draft=''; resizeInput(); render();scrollToBottom();
  const token = state.turnstileToken; state.turnstileToken = '';
  let restoreQuestion=false;
  let lifecycleStatusShown=false;
  try {
    const body = new FormData();
    if(model.model_id===UI_MODEL_IDS.M7||isCombined){
      body.append('model_id',model.model_id);
      for(const item of images)body.append('images',item.file,item.file.name);
    }else{body.append('model_id',model.model_id);body.append('image',images[0].file,images[0].file.name);}
    body.append('question', question);
    body.append('turnstile', token);
    if (maxNewTokens !== DEFAULT_MAX_NEW_TOKENS) body.append('max_new_tokens',String(maxNewTokens));
    if (state.authSession) {
      body.append('conversation_id',session.id);
      body.append('conversation_title',session.title);
      body.append('user_message_id',userMessage.id);
      body.append('assistant_message_id',assistant.id);
      if (saveImageRequested) body.append('save_image','true');
      if (saveImageRequested&&model.model_id===UI_MODEL_IDS.M7)body.append('image_set_id',session.imageSetId);
    }
    const endpoint=isCombined?'/infer-combined':model.model_id===UI_MODEL_IDS.M7?'/infer-multi':'/infer';
    const response = await fetch(cfg.API_BASE_URL.replace(/\/$/,'') + endpoint, {
      method: 'POST', body,
      headers:state.authSession ? {'Authorization':`Bearer ${state.authSession.access_token}`} : {},
      signal: AbortSignal.timeout(INFERENCE_TIMEOUT_MS),
    });
    let payload;
    try { payload = await response.json(); } catch { throw Error('Gateway trả về dữ liệu không hợp lệ.'); }
    if (!response.ok) {
      if(Object.hasOwn(BACKEND_STATUS_LABELS,payload.backend_status)&&payload.backend_status!=='Ready')restoreQuestion=true;
      if(Object.hasOwn(BACKEND_STATUS_LABELS,payload.backend_status)) {
        lifecycleStatusShown=true;
        const details={status:payload.backend_status,reason:payload.backend_reason,checked_at:payload.backend_checked_at||payload.timestamp,
          space_status:payload.backend_space_status,space_stage:payload.backend_space_stage,
          wake_requested_at:payload.backend_wake_requested_at,elapsed_ms:payload.backend_elapsed_ms,wake_retry_after_ms:payload.backend_wake_retry_after_ms,wake_retry_at:payload.backend_wake_retry_at};
        setBackendLifecycleStatus(payload.backend_status,details.checked_at,details);
        const delay=nextStartupPollMs(payload.backend_status,state.startupPolls);
        if(delay){state.startupPolls++;state.backendStatusTimer=setTimeout(()=>void checkBackendStatus(),delay);}
      }
      if (payload.code === 'EXTENDED_BACKEND_UNAVAILABLE') {
        state.models=state.models.map(item=>item.model_id===UI_MODEL_IDS.EXTENDED?{...item,enabled:false}:item);syncModelControls();syncTokenControls();
      }
      if(payload.code==='INFERENCE_BUSY')restoreQuestion=true;
      const suffix = response.status === 429 ? retryLabel(response.headers.get('Retry-After')) : '';
      const safeCode = typeof payload.code === 'string' && /^[A-Z0-9_]{2,64}$/.test(payload.code) ? payload.code : '';
      const requestId = typeof (payload.request_id || response.headers.get('X-Request-ID')) === 'string'
        ? String(payload.request_id || response.headers.get('X-Request-ID')).slice(0, 64) : '';
      const upstreamStatus = Number.isInteger(payload.upstream_status) ? `upstream HTTP ${payload.upstream_status}` : '';
      const timestamp = typeof payload.timestamp === 'string' && !Number.isNaN(Date.parse(payload.timestamp))
        ? `lúc ${new Date(payload.timestamp).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}` : '';
      const diagnostic = [
        `HTTP ${response.status}`,
        upstreamStatus,
        safeCode ? `mã ${safeCode}` : '',
        requestId ? `request ${requestId}` : '',
        timestamp,
      ].filter(Boolean).join(' · ');
      assistant.meta={status:'ERROR',request_id:requestId||null,error_code:safeCode||null,http_status:response.status,timestamp:payload.timestamp||null};
      throw Error(`${payload.message || `Gateway từ chối (${response.status}).`}${suffix}\n${diagnostic}`);
    }
    if (payload.status !== 'INFERENCE_COMPLETED') throw Error('Backend không hoàn thành lượt suy luận.');
    if(isCombined){
      const meta=payload.provenance;
      if(!meta||meta.verification_status!=='VERIFIED'||meta.inference_mode!==expectedInferenceMode(model.model_id)||meta.model_id!==model.model_id||
        meta.max_new_tokens!==96||meta.requested_max_new_tokens!==96||!Number.isInteger(meta.output_tokens)||meta.output_tokens<0||meta.output_tokens>96||meta.image_count!==images.length)
        throw Error('Provenance Combined không khớp model, số ảnh hoặc giới hạn đã chọn. Kết quả chưa được xác nhận.');
    }
    assistant.text = typeof payload.answer === 'string' ? payload.answer : '';
    assistant.meta = payload.provenance || null;
    if(assistant.meta)assistant.meta={...assistant.meta,request_id:payload.request_id||null,client_recorded_at:new Date().toISOString()};
    if(currentModel()?.model_id===model.model_id && state.backendState==='NOT_VERIFIED'){
      const checkedAt=new Date().toISOString();
      setBackendLifecycleStatus('Ready',checkedAt,{status:'Ready',reason:'inference_completed',checked_at:checkedAt,
        space_status:'Running',endpoint_status:'Ready'});
      clearTimeout(state.backendStatusTimer);
      state.backendStatusTimer=setTimeout(()=>void checkBackendStatus(),5000);
    }
     assistant.createdAt = new Date().toISOString();
    if (payload.image_saved === true) session.imageStored = true;
    if (isCombined||payload.history_mode === 'LOCAL_ONLY')
      assistant.notice = isCombined?'Combined: cuộc trò chuyện chỉ được giữ trong tab; chưa đồng bộ lên tài khoản.':payload.history_save_reason==='M7_ONE_IMAGE_SCHEMA_LIMIT'?'M7 một ảnh: cuộc trò chuyện và ảnh chỉ giữ trong tab; chưa đồng bộ lên tài khoản.':'M7: cuộc trò chuyện chỉ được giữ trong tab này; chưa đồng bộ lên tài khoản.';
    else if (payload.history_mode === 'TEXT_ONLY')
      assistant.notice = 'Đã đồng bộ văn bản; bộ ảnh chưa được lưu đầy đủ trên tài khoản.';
    else if(payload.history_saved===true)
      assistant.notice=session.imageStored?'Đã đồng bộ · có ảnh đã lưu':'Đã đồng bộ · chỉ lưu văn bản';
    else if (!isCombined&&state.authSession && payload.history_saved === false)
      showError('Đã nhận câu trả lời nhưng chưa đồng bộ được lượt chat vào tài khoản.');
    else if (saveImageRequested && payload.image_saved === false)
      showError('Đã đồng bộ câu hỏi và câu trả lời, nhưng ảnh chưa được lưu vào lịch sử.');
    if(state.authSession&&payload.history_saved===true)session.remote=true;
  } catch (error) {
    if(restoreQuestion){refs.question.value=question;session.draft=question;resizeInput();}
    const message = error?.name === 'TimeoutError'
      ? 'Trình duyệt đã chờ quá 8 phút. Request có thể đã tới backend; kiểm tra trạng thái trước khi gửi lại và dùng CAPTCHA mới nếu thử thủ công.'
      : (error.message || 'Lỗi kết nối.');
    assistant.text = 'Không thể hoàn thành lượt suy luận. ' + message;
    // The failed assistant turn already shows the diagnostic. Keep one visible copy.
    if(!lifecycleStatusShown && state.active!==session.id)showError(message);
  } finally {
    if(!assistant.createdAt)assistant.createdAt=new Date().toISOString();
    assistant.loading = false; state.busy = false; resetChallenge();
    window.dispatchEvent(new CustomEvent('vinfqa:inference-finished'));
    render(); refs.question.focus();
  }
}
function resizeInput() { refs.question.style.height = 'auto'; refs.question.style.height = Math.min(refs.question.scrollHeight,160)+'px'; }
function setServiceState(ready, label) {
  state.serviceReady = ready; updateSendState(); refs.status.classList.toggle('ready',ready);
  refs.status.classList.toggle('paused',!ready); refs.status.lastChild.textContent = label;
  const menu=document.querySelector('.system-menu');
  if(menu){menu.dataset.gateway=ready?'ready':'unavailable';if(!ready)menu.dataset.state='unavailable';}
}
const BACKEND_STATUS_LABELS=Object.freeze({Sleeping:'Backend đang ngủ',WakeRequested:'Đã yêu cầu đánh thức',Starting:'Backend đang khởi động',Ready:'Backend sẵn sàng',CONFIG_MISMATCH:'Cấu hình model chưa đồng bộ',Unavailable:'Backend không khả dụng',NOT_VERIFIED:'Backend chưa xác minh'});
let backendWaitClock=null;
function backendWarningText(status,details=state.backendDetails){
  const elapsed=details?.wake_requested_at?formatWaitElapsed(details.wake_requested_at):'';
  const elapsedLabel=elapsed?` Đã chờ ${elapsed}; chưa có ETA đáng tin cậy.`:'';
  if(status==='Sleeping')return 'Space đang ngủ. Bấm Đánh thức; ảnh và câu hỏi hiện tại sẽ được giữ nguyên.';
  if(status==='WakeRequested'&&['wake_response_unverified','wake_request_failed'].includes(details?.reason))return `Phản hồi yêu cầu đánh thức chưa xác định; Gateway tiếp tục theo dõi runtime, chưa gửi inference.${elapsedLabel}`;
  if(status==='WakeRequested')return `Đã gửi yêu cầu đánh thức. Đang kiểm tra trạng thái Space.${elapsedLabel}`;
  if(status==='Starting')return `Space đang khởi động${details?.space_stage?` (${details.space_stage})`:''}; model sẽ Ready sau khi endpoint Gradio sẵn sàng.${elapsedLabel}`;
  if(status==='Unavailable'&&details?.reason==='startup_timeout')return `Hết thời gian chờ khởi động (${elapsed||'10 phút'}). Không có inference nào được gửi; kiểm tra Space rồi thử lại thủ công.`;
  if(status==='Unavailable'&&details?.reason==='space_paused')return 'Space đang Pause. Chỉ chủ sở hữu có thể khởi động lại từ Hugging Face; mở mục Admin để xem thao tác.';
  if(status==='Unavailable'&&details?.reason?.startsWith('wake_')){const retryAt=details?.wake_retry_at?new Date(details.wake_retry_at).toLocaleTimeString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'}):'';const retry=retryAt?` Có thể thử lại sau ${retryAt}.`:Number.isFinite(details?.wake_retry_after_ms)?` Có thể thử lại sau khoảng ${Math.ceil(details.wake_retry_after_ms/1000)} giây.`:'';return `Chưa xác nhận được việc đánh thức Space.${retry}${details?.wake_http_status?` HTTP ${details.wake_http_status}.`:''}`;}
  if(status==='Unavailable')return 'Backend không khả dụng. Xem thời điểm kiểm tra và mã trạng thái trong menu hệ thống.';
  if(status==='CONFIG_MISMATCH')return 'Cấu hình model trên Gateway và Space chưa đồng bộ. Câu hỏi và ảnh vẫn được giữ; chưa có inference nào được gửi.';
  if(status==='NOT_VERIFIED'&&details?.space_status==='Running')return 'Chưa xác minh được trạng thái backend. Vui lòng thử lại sau.';
  if(status==='NOT_VERIFIED')return 'Chưa xác minh được trạng thái backend; Gateway sẽ fail closed nếu endpoint chưa sẵn sàng.';
  return '';
}
function setBackendLifecycleStatus(status,checkedAt,details=null) {
  if(!refs.backendLifecycleStatus)return;
  const known=Object.hasOwn(BACKEND_STATUS_LABELS,status)?status:'NOT_VERIFIED';
  state.backendState=known;
  state.backendDetails=details||null;
  if(!isBackendWaiting(known))state.startupPolls=0;
  refs.backendLifecycleStatus.dataset.state=known==='Ready'?'ready':isBackendWaiting(known)?'starting':known==='Sleeping'?'sleeping':known==='Unavailable'?'unavailable':'unknown';
  const menu=document.querySelector('.system-menu');
  if(menu)menu.dataset.state=known==='Ready'&&state.serviceReady?'ready':isBackendWaiting(known)||known==='Sleeping'?'starting':known==='Unavailable'||!state.serviceReady?'unavailable':'unknown';
  const checked=typeof checkedAt==='string'&&!Number.isNaN(Date.parse(checkedAt))?` · kiểm tra ${new Date(checkedAt).toLocaleTimeString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})}`:'';
  refs.backendLifecycleStatus.lastElementChild.textContent=' '+backendStatusLabel(known,details?.reason)+checked;
  const statusCheck=$('#backendStatusCheck');
  if(statusCheck)statusCheck.textContent=known==='NOT_VERIFIED'&&details?.space_status==='Running'?'Kiểm tra endpoint':'Kiểm tra lại backend';
  const statusCheckResult=$('#backendStatusCheckResult');if(statusCheckResult)statusCheckResult.hidden=true;
  const warning=document.querySelector('#backendComposerWarning');
  if(warning){
    warning.hidden=known==='Ready'||(known==='NOT_VERIFIED'&&details?.space_status==='Running'&&['model_endpoint_not_checked','readiness_check_failed'].includes(details?.reason));
    const wakeButton=$('#backendWake');
    const retryable=known==='Sleeping'||(known==='Unavailable'&&['startup_timeout','wake_response_unverified','wake_request_failed','wake_redirect_unverified','wake_http_rejected','wake_cooldown'].includes(details?.reason));
    wakeButton.hidden=!retryable;
    wakeButton.textContent=known==='Sleeping'?'Đánh thức backend':'Thử đánh thức lại';
    const retryMs=Number.isFinite(details?.wake_retry_after_ms)?Math.max(0,details.wake_retry_after_ms):0;
    wakeButton.disabled=retryMs>0;
    wakeButton.title=retryMs>0?`Có thể thử lại sau khoảng ${Math.ceil(retryMs/1000)} giây`:'';
    if(state.backendWakeRetryTimer)clearTimeout(state.backendWakeRetryTimer);
    if(retryMs>0)state.backendWakeRetryTimer=setTimeout(()=>{wakeButton.disabled=false;wakeButton.title=''},retryMs);
    $('#backendWarningText').textContent=backendWarningText(known,details);
  }
  if(backendWaitClock)clearInterval(backendWaitClock);
  if(isBackendWaiting(known)&&details?.wake_requested_at){
    backendWaitClock=setInterval(()=>{const text=$('#backendWarningText');if(text)text.textContent=backendWarningText(known,details);},1000);
  }
  updateSendState();
}
let backendWakeBusy=false;
let backendCheckBusy=false;
async function checkBackendFromMenu(){
  if(backendCheckBusy||state.backendStatusBusy||state.busy||!state.configured)return;
  const modelId=currentModel()?.model_id;if(!modelId)return;
  const button=$('#backendStatusCheck');const result=$('#backendStatusCheckResult');
  const verifyEndpoint=state.backendDetails?.space_status==='Running';
  backendCheckBusy=true;button.disabled=true;button.textContent='Đang kiểm tra…';
  result.hidden=false;result.textContent='Đang kiểm tra model đang chọn; không gửi inference.';
  try{
    const data=await backendStatus(cfg.API_BASE_URL,modelId,BACKEND_STATUS_TIMEOUT_MS,{verifyEndpoint});
    if(currentModel()?.model_id!==modelId){result.textContent='Đã chuyển model; hãy kiểm tra lại trạng thái model mới.';return;}
    setBackendLifecycleStatus(data.backend?.status,data.backend?.checked_at,data.backend);
    result.hidden=false;result.textContent=`${backendStatusLabel(data.backend?.status,data.backend?.reason)}. Không gửi inference.`;
  }catch{
    if(currentModel()?.model_id===modelId){
      setBackendLifecycleStatus('NOT_VERIFIED',new Date().toISOString(),{reason:'readiness_check_failed',space_status:state.backendDetails?.space_status});
      result.hidden=false;result.textContent='Chưa kiểm tra được backend. Thử lại sau; không gửi inference.';
    }
  }finally{backendCheckBusy=false;button.disabled=false;button.textContent=state.backendState==='NOT_VERIFIED'&&state.backendDetails?.space_status==='Running'?'Kiểm tra endpoint':'Kiểm tra lại backend';}
}
$('#backendWake').onclick=async()=>{
  if(backendWakeBusy||state.busy)return;
  if(!state.turnstileToken){showError('Xác minh Turnstile để đánh thức backend. Sau đó cần xác minh mới trước khi gửi câu hỏi.');openVerification();return;}
  const modelId=currentModel()?.model_id;
  if(!modelId)return;
  backendWakeBusy=true;$('#backendWake').disabled=true;
  const token=state.turnstileToken;resetChallenge();
  try{
    const backend=await wakeBackend(cfg.API_BASE_URL,modelId,token);
    if(currentModel()?.model_id===modelId){setBackendLifecycleStatus(backend.status,backend.checked_at,backend);const delay=nextStartupPollMs(backend.status,state.startupPolls);if(delay){state.startupPolls++;state.backendStatusTimer=setTimeout(()=>void checkBackendStatus(),delay);}}
    if(backend.status==='Ready')showError('Backend đã sẵn sàng. Xác minh Turnstile mới rồi gửi câu hỏi thủ công.');
  }catch{void checkBackendStatus();}
  finally{backendWakeBusy=false;$('#backendWake').disabled=false;}
};
const autoVerifyAttempted=new Set();
async function checkBackendStatus() {
  if (!refs.backendLifecycleStatus || document.hidden || !state.configured) return;
  clearTimeout(state.backendStatusTimer);
  if(state.backendStatusBusy){state.backendStatusQueued=true;return;}
  const model=currentModel();if(!model)return;
  const requestedModelId=model.model_id;
  state.backendStatusBusy=true;
  const checkButton=$('#backendStatusCheck');
  if(checkButton){checkButton.disabled=true;checkButton.textContent='Đang kiểm tra…';}
  try {
    let data=await backendStatus(cfg.API_BASE_URL,requestedModelId,BACKEND_STATUS_TIMEOUT_MS);
    let status=Object.hasOwn(BACKEND_STATUS_LABELS,data.backend?.status)?data.backend.status:'NOT_VERIFIED';
    if(status==='NOT_VERIFIED'&&data.backend?.reason==='model_endpoint_not_checked'&&data.backend?.space_status==='Running'&&
      !autoVerifyAttempted.has(requestedModelId)&&currentModel()?.model_id===requestedModelId){
      autoVerifyAttempted.add(requestedModelId);
      setBackendLifecycleStatus(status,data.backend.checked_at,data.backend);
      try{
        data=await backendStatus(cfg.API_BASE_URL,requestedModelId,BACKEND_STATUS_TIMEOUT_MS,{verifyEndpoint:true});
        status=Object.hasOwn(BACKEND_STATUS_LABELS,data.backend?.status)?data.backend.status:'NOT_VERIFIED';
      }catch{
        data={backend:{status:'NOT_VERIFIED',reason:'readiness_check_failed',space_status:'Running',checked_at:new Date().toISOString()}};
        status='NOT_VERIFIED';
      }
    }
    if(currentModel()?.model_id===requestedModelId)setBackendLifecycleStatus(status,data.backend?.checked_at,data.backend);else state.backendStatusQueued=true;
    const delay=nextStartupPollMs(status,state.startupPolls);
    if(delay){state.startupPolls++;state.backendStatusTimer=setTimeout(()=>void checkBackendStatus(),delay);}
  } catch {
    if(currentModel()?.model_id===requestedModelId)setBackendLifecycleStatus('NOT_VERIFIED');
    else state.backendStatusQueued=true;
  }
  finally {
    state.backendStatusBusy=false;
    if(checkButton){checkButton.disabled=backendCheckBusy;checkButton.textContent=state.backendState==='NOT_VERIFIED'&&state.backendDetails?.space_status==='Running'?'Kiểm tra endpoint':'Kiểm tra lại backend';}
    if(state.backendStatusQueued&&!document.hidden){state.backendStatusQueued=false;setTimeout(()=>void checkBackendStatus(),0);}
  }
}
function scheduleHealthRetry() {
  if (state.healthAttempt >= HEALTH_RETRY_DELAYS_MS.length || document.hidden) return;
  clearTimeout(state.healthTimer);
  const delay = HEALTH_RETRY_DELAYS_MS[state.healthAttempt++];
  state.healthTimer = setTimeout(()=>void checkService(),delay);
}
async function checkService(resetAttempts = false) {
  if (resetAttempts) state.healthAttempt = 0;
  clearTimeout(state.healthTimer);
  try {
    const {response,data} = await gatewayJson(cfg.API_BASE_URL,'/health',HEALTH_TIMEOUT_MS);
    const ready = response.ok && data.status === 'ready';
    state.supportedTokenLimits = readSupportedTokenLimits(data,cfg.EXTENDED_DEMO_UI_ENABLED === true);
    state.models=uiModelCapabilities(data);
    syncModelControls();
    syncTokenControls();
    setServiceState(ready,ready ? ' Gateway sẵn sàng' : ' Đang khóa inference');
    void checkBackendStatus();
    if (!ready) scheduleHealthRetry();
  } catch {
    state.supportedTokenLimits = [DEFAULT_MAX_NEW_TOKENS];state.models=uiModelCapabilities(null);syncModelControls();syncTokenControls();
    setServiceState(false,' Gateway chưa sẵn sàng'); scheduleHealthRetry();
  }
}
function renderTurnstileWidget() {
  clearTimeout(state.turnstileTimer);
  const panel=document.querySelector('.inline-verification');
  if(!panel?.classList.contains('is-open')||refs.proof.dataset.state==='verified')return;
  if(['error','expired','timeout','unavailable'].includes(refs.proof.dataset.state))return;
  const theme=root.classList.contains('theme-light')?'light':'dark';
  if(state.widgetId!==null&&state.turnstileTheme!==theme)removeTurnstileWidget();
  if(state.widgetId!==null){
    if(state.turnstileNeedsReset){
      try{window.turnstile.reset(state.widgetId);state.turnstileNeedsReset=false;setProofState('loading');}
      catch{removeTurnstileWidget();setProofState('error');updateSendState();}
    }
    return;
  }
  if (!window.turnstile) {
    if (Date.now()-state.turnstileStartedAt >= TURNSTILE_LOAD_TIMEOUT_MS) {
      setProofState('unavailable');updateSendState();
      return;
    }
    state.turnstileTimer = setTimeout(renderTurnstileWidget,350); return;
  }
  if(refs.turnstile.getBoundingClientRect().width<100){
    state.turnstileTimer=setTimeout(renderTurnstileWidget,100);return;
  }
  const epoch=++state.turnstileEpoch;
  setProofState('loading');
  try {
    state.widgetId = window.turnstile.render(refs.turnstile, turnstileWidgetOptions({
      sitekey:cfg.TURNSTILE_SITE_KEY,theme,isCurrent:()=>epoch===state.turnstileEpoch,
      onVerified:token=>{
        const sendPending=pendingSendMatches(state.pendingSend);
        state.pendingSend=null;
        state.turnstileToken = token; setProofState('verified'); updateSendState();
        if(sendPending&&!refs.send.disabled)void send();
      },
      onExpired:()=>{state.turnstileToken='';state.turnstileNeedsReset=true;setProofState('expired');updateSendState();},
      onTimeout:()=>{state.turnstileToken='';state.turnstileNeedsReset=true;setProofState('timeout');updateSendState();},
      onError:errorCode=>{
        state.turnstileToken='';state.turnstileNeedsReset=true;
        state.turnstileErrorCode=errorCode;
        setProofState('error');updateSendState();
      },
    }));
    state.turnstileTheme=theme;
    refs.turnstileStatus.textContent=turnstileStatusText('loading');
  } catch {state.turnstileErrorCode='';setProofState('error');updateSendState();}
}
function removeTurnstileWidget(){
  clearTimeout(state.turnstileTimer);
  state.turnstileEpoch++;
  if (window.turnstile && state.widgetId !== null) {
    try { window.turnstile.remove(state.widgetId); } catch {}
  }
  state.widgetId=null;state.turnstileTheme='';refs.turnstile.replaceChildren();
}
function retryTurnstile(){
  state.turnstileToken='';state.turnstileErrorCode='';state.turnstileNeedsReset=true;
  state.turnstileStartedAt=Date.now();setProofState('loading');updateSendState();
  renderTurnstileWidget();
}
function initTurnstile() {
  if (!state.configured) { setProofState('unavailable'); refs.status.classList.add('paused'); refs.status.lastChild.textContent = ' Chế độ xem trước'; return; }
  setProofState('idle'); void checkService(true);
}
function resetRecall(){state.recallIndex=-1;state.recallDraft='';}
refs.question.addEventListener('input',()=>{if(state.recallIndex>=0)resetRecall();if(current())current().draft=refs.question.value;resizeInput();updateSendState();});
refs.question.addEventListener('keydown',(event)=>{
  if(event.isComposing||event.keyCode===229)return;
  if((event.key==='ArrowUp'||event.key==='ArrowDown')&&!event.altKey&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey){
    const result=recallQuestion(current()?.messages||[],state.recallIndex,state.recallDraft,event.key==='ArrowUp'?'up':'down',refs.question.value);
    if(result){
      event.preventDefault();
      state.recallIndex=result.index;state.recallDraft=result.draft;refs.question.value=result.value;if(current())current().draft=result.value;
      if(event.key==='ArrowDown'&&result.index===(current()?.messages||[]).filter(item=>item.role==='user').length)resetRecall();
      resizeInput();updateSendState();return;
    }
  }
  if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();resetRecall();submitOrVerify();}
});
refs.send.addEventListener('click',submitOrVerify);
for (const input of refs.tokenInputs) input.addEventListener('change',()=>{
  const token=Number(input.value);const previous=current()?.maxNewTokens||(current()?.modelId===UI_MODEL_IDS.EXTENDED?64:32);
  const target=backendForUiChoice('qwen4b',token,state.models);
  if(!target||!switchBackend(target.model_id,token)){const old=refs.tokenInputs.find(item=>Number(item.value)===previous);if(old)old.checked=true;}
  syncTokenControls();updateSendState();
});
refs.imageInput.addEventListener('change',(e)=>{void queueChooseFiles(e.target.files);e.target.value='';});
function switchBackend(next,token=Number(MODEL_REGISTRY[next]?.tokenLimits?.[0]||64)){
  const session=current();if(!session)return false;
  if(next===session.modelId){session.maxNewTokens=token;syncModelControls();syncTokenControls();updateSendState();updateStorageNotice();return true;}
  if((sessionLocked(session)||imagesOf(session).length)&&!confirm('Đổi backend sẽ bắt đầu cuộc trò chuyện mới để không trộn ảnh hoặc lịch sử. Tiếp tục?')){refs.modelSelector.value=session.modelId;return false;}
  const draft=refs.question.value;state.imageOperation++;
  if(sessionLocked(session)||imagesOf(session).length)addSession();
  const target=current();target.modelId=next;target.maxNewTokens=token;target.draft=draft;refs.question.value=draft;resizeInput();
  refs.modelSelector.value=next;const selected=refs.tokenInputs.find(item=>Number(item.value)===token);if(selected)selected.checked=true;
  syncModelControls();syncImageChip();syncTokenControls();updateSendState();updateStorageNotice();showError();setBackendLifecycleStatus('NOT_VERIFIED');void checkBackendStatus();return true;
}
const sidebarWidthKey='vinfqa.sidebar.width';
const sidebarResize=$('#sidebarResize');
const sidebarDefaultWidth=264;
let sidebarPreferredWidth=sidebarDefaultWidth;
try{const saved=Number(localStorage.getItem(sidebarWidthKey));if(Number.isFinite(saved)&&saved>=220&&saved<=420)sidebarPreferredWidth=saved;}catch{}
const sidebarMaxWidth=()=>Math.max(220,Math.min(420,innerWidth-600));
function applySidebarWidth(){
  const max=sidebarMaxWidth();
  const width=Math.max(220,Math.min(sidebarPreferredWidth,max));
  $('#app').style.setProperty('--sidebar-width',`${width}px`);
  sidebarResize.setAttribute('aria-valuemax',String(max));
  sidebarResize.setAttribute('aria-valuenow',String(width));
  sidebarResize.setAttribute('aria-valuetext',`${width} pixel`);
}
function setSidebarWidth(width){
  sidebarPreferredWidth=Math.max(220,Math.min(width,sidebarMaxWidth()));
  applySidebarWidth();
  try{localStorage.setItem(sidebarWidthKey,String(sidebarPreferredWidth));}catch{}
}
applySidebarWidth();
addEventListener('resize',applySidebarWidth);
sidebarResize.addEventListener('pointerdown',event=>{
  if(event.button!==0||innerWidth<=1024||$('#app').classList.contains('sidebar-collapsed'))return;
  event.preventDefault();sidebarResize.setPointerCapture(event.pointerId);
  sidebarResize.classList.add('is-resizing');document.body.classList.add('sidebar-resizing');
});
sidebarResize.addEventListener('pointermove',event=>{
  if(!sidebarResize.hasPointerCapture(event.pointerId))return;
  setSidebarWidth(event.clientX);
});
function finishSidebarResize(event){
  if(sidebarResize.hasPointerCapture(event.pointerId))sidebarResize.releasePointerCapture(event.pointerId);
  sidebarResize.classList.remove('is-resizing');document.body.classList.remove('sidebar-resizing');
}
sidebarResize.addEventListener('pointerup',finishSidebarResize);
sidebarResize.addEventListener('pointercancel',finishSidebarResize);
sidebarResize.addEventListener('dblclick',()=>setSidebarWidth(sidebarDefaultWidth));
sidebarResize.addEventListener('keydown',event=>{
  const delta=event.key==='ArrowLeft'?-16:event.key==='ArrowRight'?16:0;
  if(delta){event.preventDefault();setSidebarWidth(Number(sidebarResize.getAttribute('aria-valuenow'))+delta);}
  else if(event.key==='Home'){event.preventDefault();setSidebarWidth(sidebarDefaultWidth);}
});
const chatTooltip=htmlElement('div','chat-title-tooltip');
chatTooltip.id='chatTitleTooltip';chatTooltip.role='tooltip';chatTooltip.hidden=true;document.body.append(chatTooltip);
let tooltipTimer=null;let tooltipItem=null;
function hideChatTooltip(){
  clearTimeout(tooltipTimer);tooltipTimer=null;
  if(tooltipItem)tooltipItem.removeAttribute('aria-describedby');
  tooltipItem=null;chatTooltip.hidden=true;
}
function showChatTooltip(item){
  hideChatTooltip();
  const title=item?.querySelector('.chat-title');
  if(!title)return;
  const collapsed=$('#app').classList.contains('sidebar-collapsed');
  if(!collapsed&&title.scrollWidth<=title.clientWidth+1)return;
  tooltipItem=item;
  tooltipTimer=setTimeout(()=>{
    if(!item.isConnected||tooltipItem!==item)return;
    chatTooltip.textContent=title.textContent;
    chatTooltip.hidden=false;
    item.setAttribute('aria-describedby',chatTooltip.id);
    const rect=item.getBoundingClientRect();const tip=chatTooltip.getBoundingClientRect();
    const left=rect.right+8+tip.width<=innerWidth-12?rect.right+8:Math.max(12,rect.left-tip.width-8);
    chatTooltip.style.left=`${left}px`;
    chatTooltip.style.top=`${Math.max(12,Math.min(rect.top+(rect.height-tip.height)/2,innerHeight-tip.height-12))}px`;
  },180);
}
refs.chatList.addEventListener('pointerover',event=>{const item=event.target.closest('.chat-item');if(item&&item!==tooltipItem)showChatTooltip(item);});
refs.chatList.addEventListener('pointerout',event=>{const item=event.target.closest('.chat-item');if(item&&!item.contains(event.relatedTarget))hideChatTooltip();});
refs.chatList.addEventListener('focusin',event=>{const item=event.target.closest('.chat-item');if(item)showChatTooltip(item);});
refs.chatList.addEventListener('focusout',event=>{if(event.target.closest('.chat-item'))hideChatTooltip();});
refs.chatList.addEventListener('scroll',hideChatTooltip,{passive:true});
refs.chatSearch?.addEventListener('input',()=>{state.chatSearch=refs.chatSearch.value;renderSidebar();});
refs.sidebar.addEventListener('scroll',hideChatTooltip,{passive:true});
addEventListener('resize',hideChatTooltip);
refs.modelSelector.addEventListener('change',()=>{const next=refs.modelSelector.value;switchBackend(next);});
refs.saveImage.addEventListener('change',()=>{const session=current();if(session&&!sessionLocked(session))session.imageSavePreference=Boolean(state.authSession&&refs.saveImage.checked);});
$('#newChat').onclick=()=>{if(!state.busy){const defaultInput=refs.tokenInputs.find((input)=>Number(input.value)===DEFAULT_MAX_NEW_TOKENS);if(defaultInput)defaultInput.checked=true;addSession();showError();closeSidebar();}};
function closeSidebar(restoreFocus = false){refs.sidebar.classList.remove('open');refs.sidebarBackdrop.hidden=true;if(restoreFocus)refs.openSidebar.focus();}
refs.openSidebar.onclick=()=>{hideChatTooltip();if(matchMedia('(min-width: 1025px)').matches){document.querySelector('.app-shell').classList.toggle('sidebar-collapsed');applySidebarWidth();return;}refs.sidebar.classList.add('open');refs.sidebarBackdrop.hidden=false;refs.closeSidebar.focus();};
refs.closeSidebar.onclick=()=>closeSidebar(true);
refs.sidebarBackdrop.onclick=()=>closeSidebar(true);
$('#themeToggle').onclick=()=>{root.classList.toggle('theme-light');const light=root.classList.contains('theme-light');setIcon($('#themeToggle'),light?'moon':'sun');$('#themeToggle').title=light?'Chuyển sang giao diện tối':'Chuyển sang giao diện sáng';$('#themeToggle').setAttribute('aria-label',$('#themeToggle').title);try{localStorage.setItem('vinfqa.theme',light?'light':'dark');}catch{}if(!state.turnstileToken&&document.querySelector('.inline-verification')?.classList.contains('is-open'))requestAnimationFrame(renderTurnstileWidget);};
$('#aboutToggle').onclick=()=>$('#aboutDialog').showModal();
$('#closeAbout').onclick=()=>$('#aboutDialog').close();
$('#understood').onclick=()=>$('#aboutDialog').close();
$('#closeImageViewer').onclick=()=>refs.imageViewer.close();
refs.imageViewer.addEventListener('click',(event)=>{if(event.target===refs.imageViewer)refs.imageViewer.close();});
refs.imageViewer.addEventListener('close',()=>refs.imageViewerContent.removeAttribute('src'));
refs.refreshCaptcha.onclick=()=>{showError();retryTurnstile();};
$('#examples').addEventListener('click',(event)=>{
  const button=event.target.closest('[data-prompt]');if(button){refs.question.value=button.dataset.prompt;if(current())current().draft=refs.question.value;resizeInput();updateSendState();refs.question.focus();}
});
$('#loadSampleImages').addEventListener('click',async()=>{
  const model=currentModel();if(!model){showError('Mã mô hình không khả dụng.');return;}
  const sessionId=state.active;
  if(sessionLocked(current())){showError('Hãy tạo cuộc trò chuyện mới trước khi nạp ảnh mẫu.');return;}
  if(imagesOf(current()).length&&!confirm('Thay bộ ảnh đang chọn bằng ảnh mẫu tổng hợp?'))return;
  try{
    const names=[UI_MODEL_IDS.M7,UI_MODEL_IDS.COMBINED_UNIFORM,UI_MODEL_IDS.COMBINED_BALANCED,UI_MODEL_IDS.NB256_UNIFORM].includes(model.model_id)?['khu-vuc-a','khu-vuc-b','khu-vuc-c','khu-vuc-d']:['khu-vuc-a'];
    const files=await Promise.all(names.map(async(name)=>{const response=await fetch(`./assets/samples/${name}.png`,{credentials:'omit',cache:'force-cache'});if(!response.ok)throw Error('Không tải được ảnh mẫu.');return new File([await response.blob()],`${name}.png`,{type:'image/png'});}));
    if(state.active===sessionId&&currentModel()?.model_id===model.model_id){await queueChooseFiles(files,{replace:true});document.querySelector('.attachment-menu').open=false;}
  }catch(error){showError(error.message||'Không nạp được ảnh mẫu.');}
});
window.addEventListener('keydown',(event)=>{if(event.key==='Escape'&&refs.sidebar.classList.contains('open'))closeSidebar(true);if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'){event.preventDefault();if(!state.busy) addSession();}});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&state.configured){void checkService(true);void checkBackendStatus();}});
let dragDepth = 0;
const isFileDrag = (event) => Array.from(event.dataTransfer?.types || []).includes('Files');
refs.composer.addEventListener('dragenter',(event)=>{
  if(!isFileDrag(event))return;
  event.preventDefault();dragDepth+=1;
  if(!state.busy&&(!sessionLocked(current())||current()?.imageRestoreExpected))refs.composer.classList.add('drag-active');
});
refs.composer.addEventListener('dragover',(event)=>{
  if(!isFileDrag(event))return;
  event.preventDefault();
  event.dataTransfer.dropEffect=!state.busy&&(!sessionLocked(current())||current()?.imageRestoreExpected)?'copy':'none';
});
refs.composer.addEventListener('dragleave',(event)=>{
  if(!isFileDrag(event))return;
  dragDepth=Math.max(0,dragDepth-1);if(dragDepth===0)refs.composer.classList.remove('drag-active');
});
refs.composer.addEventListener('drop',(event)=>{
  if(!isFileDrag(event))return;
  event.preventDefault();dragDepth=0;refs.composer.classList.remove('drag-active');
  if(state.busy)return;
  if(sessionLocked(current())&&!current()?.imageRestoreExpected){showError('Bộ ảnh đã khóa cho cuộc trò chuyện. Hãy tạo hội thoại mới để đổi ảnh.');return;}
  void queueChooseFiles(event.dataTransfer.files);
});
document.addEventListener('dragend',()=>{dragDepth=0;refs.composer.classList.remove('drag-active');});
for (const link of [refs.accountLink,refs.sidebarLogin,refs.sidebarRegister]) {
  link.addEventListener('click',(event)=>{
    if (!state.authSession) return;
    event.preventDefault(); void logoutAccount();
  });
}
async function initialize() {
  try{if(localStorage.getItem('vinfqa.theme')==='light')root.classList.add('theme-light');}catch{}
  setupProgressiveDisclosure();
  if (authConfigured) state.authSession = await getSession();
  updateAccountUI();
  await loadRemoteHistory();
  addSession();
  syncModelControls();
  initTurnstile();
}
void initialize();
if(!state.configured) showError('Đây là bản giao diện xem trước. Quản trị viên cần cấu hình config.js và Cloudflare Worker trước khi mở suy luận công khai.');
