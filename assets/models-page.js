import {MODEL_REGISTRY,uiModelCapabilities} from './model-registry.mjs';
import {gatewayJson} from './platform-api.mjs';

const status=document.getElementById('modelsStatus');
const cards=document.getElementById('modelCards');
const api=window.VINFQA_PUBLIC_CONFIG?.API_BASE_URL;
function addText(parent,tag,value,className=''){
  const node=document.createElement(tag);node.textContent=value;if(className)node.className=className;parent.append(node);return node;
}
function render(payload){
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
  status.textContent=payload.status==='ready'?'Capabilities đã đọc từ Gateway. Trạng thái backend cần kiểm tra riêng trước khi suy luận.':'Gateway đang tạm dừng; danh sách chỉ mô tả cấu hình được quảng bá.';
}
if(!api){status.textContent='Chưa cấu hình Gateway.';}else{
  try{
    const {response,data}=await gatewayJson(api,'/health');
    if(!response.ok)throw Error('HEALTH_UNAVAILABLE');
    render(data);
  }catch{status.textContent='Chưa xác minh được capabilities từ Gateway. Không hiển thị trạng thái giả.';}
}
