import {MODEL_REGISTRY,uiModelCapabilities} from './model-registry.mjs';
import {gatewayJson} from './platform-api.mjs';

const status=document.getElementById('modelsStatus');
const cards=document.getElementById('modelCards');
const api=window.VINFQA_PUBLIC_CONFIG?.API_BASE_URL;
function addText(parent,tag,value,className=''){
  const node=document.createElement(tag);node.textContent=value;if(className)node.className=className;parent.append(node);return node;
}
function renderResearchResults(data){
  const root=document.getElementById('researchResults');
  const status=root.querySelector('[role="status"]');
  if(data?.evidence_id!=='NB252-FROZEN-MATCHED-DEV-1208'||!Array.isArray(data.arms)||data.arms.length!==5){
    status.textContent='Evidence không hợp lệ; không hiển thị điểm số.';return;
  }
  status.textContent=`${data.title} · ${data.metric} · đánh giá offline exploratory, không phải kết quả inference trực tuyến.`;
  const chartGrid=document.createElement('div');chartGrid.className='research-evidence-chart';
  for(const domain of ['single','multi','macro']){
    const card=document.createElement('article');card.className='research-chart-card';
    addText(card,'h3',`${domain==='single'?'Ảnh đơn':domain==='multi'?'Nhiều ảnh':'Macro'} · n=${data.sample_counts[domain]}`);
    const chart=document.createElement('div');chart.className='research-chart-list';chart.setAttribute('role','group');chart.setAttribute('aria-label',`${data.metric} theo model: ${domain}`);
    data.arms.forEach(arm=>{
      const row=document.createElement('div');row.className='research-chart-row';
      const head=document.createElement('div');head.className='research-chart-head';
      addText(head,'span',arm.label);addText(head,'span',Number(arm[domain]).toFixed(3));
      const meter=document.createElement('progress');meter.className=arm.origin==='NEW_INFERENCE'?'research-meter-new':'research-meter-historical';meter.max=1;meter.value=Math.max(0,Math.min(1,Number(arm[domain])));meter.setAttribute('aria-label',`${arm.label}: ${Number(arm[domain]).toFixed(3)}`);
      row.append(head,meter);chart.append(row);
    });
    card.append(chart);chartGrid.append(card);
  }
  root.append(chartGrid);
  const legend=document.createElement('p');legend.className='research-evidence-tools';
  addText(legend,'span','■ Frozen: inference mới trong NB252','research-origin-new');
  addText(legend,'span','■ Các adapter S1: predictions lịch sử được chấm lại','research-origin-historical');
  root.append(legend);
  const scroll=document.createElement('div');scroll.className='research-results-scroll';
  const table=document.createElement('table');table.className='research-results-table';
  const head=document.createElement('thead');const header=document.createElement('tr');
  for(const [title,cls] of [['Cấu hình',''],['Ảnh đơn','numeric'],['Nhiều ảnh','numeric'],['Macro','numeric'],['Nguồn prediction','']]){const th=addText(header,'th',title,cls);th.scope='col';}head.append(header);table.append(head);
  const body=document.createElement('tbody');
  for(const arm of data.arms){const row=document.createElement('tr');addText(row,'th',arm.label);row.lastElementChild.scope='row';
    for(const domain of ['single','multi','macro'])addText(row,'td',Number(arm[domain]).toFixed(4), 'numeric');
    addText(row,'td',arm.origin==='NEW_INFERENCE'?'Inference mới':'Predictions lịch sử');body.append(row);}
  table.append(body);scroll.append(table);root.append(scroll);
  const caveats=document.createElement('ul');caveats.className='research-caveats';
  for(const item of data.caveats)addText(caveats,'li',item);root.append(caveats);
  const source=addText(root,'p',`Nguồn: ${data.source_archive} · archive SHA-256 ${data.source_archive_sha256} · ${data.summary_member} SHA-256 ${data.summary_sha256}`,'platform-muted research-source');
  source.setAttribute('data-evidence-id',data.evidence_id);
}
function render(payload,catalog){
  const models=uiModelCapabilities(payload);
  cards.replaceChildren();
  for(const model of models){
    const known=MODEL_REGISTRY[model.model_id];
    const card=document.createElement('article');card.className='platform-card';
    addText(card,'h2',known.shortName);
    addText(card,'span',payload.status==='ready'&&model.enabled?'Khả dụng theo Gateway':'Chưa khả dụng theo Gateway','platform-pill');
    addText(card,'p',`Backbone: ${known.backbone}`);
    addText(card,'p',`Ảnh: ${model.image_min}–${model.image_max} · Giới hạn: ${model.max_new_tokens.join(' / ') || '—'} tokens`);
    addText(card,'p',`Model ID: ${model.model_id}`,'platform-muted');
    const imageHint=model.image_max>1
      ?`Hỗ trợ ${model.image_min}–${model.image_max} ảnh; giữ nguyên thứ tự ảnh trong phiên.`
      :'Một ảnh cố định cho mỗi phiên.';
    addText(card,'small',imageHint);
    cards.append(card);
  }
  for(const item of catalog.models){
    if(models.some(model=>model.model_id===item.model_id))continue;
    const card=document.createElement('article');card.className='platform-card';
    addText(card,'h2',MODEL_REGISTRY[item.model_id]?.shortName||item.model_id);
    const server=payload.capabilities?.models?.find(model=>model.model_id===item.model_id);
    const ready=payload.status==='ready'&&server?.enabled===true;
    addText(card,'span',ready?'Gateway công bố capability · kiểm tra backend trước khi chạy':item.status+' · không mở suy luận','platform-pill');
    addText(card,'p',`Backbone: ${item.backbone}`);
    addText(card,'p',`Chiến lược: ${item.strategy} · Seed: ${item.training_seed??'NOT_VERIFIED'} · Checkpoint: ${item.epoch??'—'} / bước ${item.optimizer_step}`);
    addText(card,'p',`Ảnh: ${item.image_min==null||item.image_max==null?'NOT_VERIFIED':`${item.image_min}–${item.image_max}`} · Giới hạn: ${item.max_new_tokens??'NOT_VERIFIED'} tokens`);
    const artifactDetails=document.createElement('details');artifactDetails.className='research-artifact-details';
    addText(artifactDetails,'summary','Provenance và artifact');
    addText(artifactDetails,'p',`Protocol: ${item.protocol_id??'NOT_VERIFIED'} · Base revision: ${item.base_revision??'NOT_VERIFIED'} · Artifact revision: ${item.artifact_revision??'chưa upload/pin'}`,'platform-muted');
    const hashState=item.artifact_verification?.adapter_file_sha256_verified_locally
      ?'weights/config được đối chiếu cục bộ với receipt':'weights chưa được xác minh độc lập';
    addText(artifactDetails,'small',`Model ID: ${item.model_id} · Adapter SHA-256: ${item.adapter_sha256??'không áp dụng'} · Config SHA-256: ${item.adapter_config_sha256??'NOT_VERIFIED'} · Archive SHA-256: ${item.archive_sha256??'NOT_VERIFIED'} · ${hashState} · Nguồn: ${item.source_artifact}`);
    card.append(artifactDetails);
    cards.append(card);
  }
  status.textContent=payload.status==='ready'?'Capabilities đã đọc từ Gateway. Trạng thái backend cần kiểm tra riêng trước khi suy luận.':'Gateway đang tạm dừng; danh sách chỉ mô tả cấu hình được quảng bá.';
}
if(!api){status.textContent='Chưa cấu hình Gateway.';}else{
  try{
    const {response,data}=await gatewayJson(api,'/health');
    if(!response.ok)throw Error('HEALTH_UNAVAILABLE');
    const catalogResponse=await fetch('./assets/research-registry.v1.json',{cache:'no-store'});
    if(!catalogResponse.ok)throw Error('CATALOG_UNAVAILABLE');
    const catalog=await catalogResponse.json();
    if(catalog.registry_version!=='research-2026-12-06-v5'||!Array.isArray(catalog.models))throw Error('CATALOG_VERSION_MISMATCH');
    render(data,catalog);
  }catch{status.textContent='Chưa xác minh được capabilities từ Gateway. Không hiển thị trạng thái giả.';}
}
try{
  const evidenceResponse=await fetch('./assets/research-results.v1.json',{cache:'no-store'});
  if(!evidenceResponse.ok)throw Error('EVIDENCE_UNAVAILABLE');
  renderResearchResults(await evidenceResponse.json());
}catch{
  const evidenceStatus=document.querySelector('#researchResults [role="status"]');
  if(evidenceStatus)evidenceStatus.textContent='Không đọc được evidence offline; không hiển thị điểm số.';
}
