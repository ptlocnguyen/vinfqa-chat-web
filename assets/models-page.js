import {MODEL_REGISTRY,uiModelCapabilities} from './model-registry.mjs';
import {gatewayJson} from './platform-api.mjs';

const status=document.getElementById('modelsStatus');
const cards=document.getElementById('modelCards');
const api=window.VINFQA_PUBLIC_CONFIG?.API_BASE_URL;
function addText(parent,tag,value,className=''){
  const node=document.createElement(tag);node.textContent=value;if(className)node.className=className;parent.append(node);return node;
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
    addText(card,'small',model.model_id==='m7-7b-nb136'?'Multi-image; giữ nguyên thứ tự 2–4 ảnh.':'Single-image; mỗi phiên dùng một ảnh.');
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
    addText(card,'p',`Protocol: ${item.protocol_id??'NOT_VERIFIED'} · Base revision: ${item.base_revision??'NOT_VERIFIED'} · Artifact revision: ${item.artifact_revision??'chưa upload/pin'}`,'platform-muted');
    const hashState=item.artifact_verification?.adapter_file_sha256_verified_locally
      ?'weights/config được đối chiếu cục bộ với receipt':'weights chưa được xác minh độc lập';
    addText(card,'small',`Model ID: ${item.model_id} · Adapter SHA-256: ${item.adapter_sha256??'không áp dụng'} · Config SHA-256: ${item.adapter_config_sha256??'NOT_VERIFIED'} · Archive SHA-256: ${item.archive_sha256??'NOT_VERIFIED'} · ${hashState} · Nguồn: ${item.source_artifact}`);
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
    if(catalog.registry_version!=='research-2026-12-06-v4'||!Array.isArray(catalog.models))throw Error('CATALOG_VERSION_MISMATCH');
    render(data,catalog);
  }catch{status.textContent='Chưa xác minh được capabilities từ Gateway. Không hiển thị trạng thái giả.';}
}
