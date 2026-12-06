export const UI_MODEL_IDS = Object.freeze({
  V04:'s3-v04-4b',EXTENDED:'s3-extended-4b',M7:'m7-7b-nb136',
  COMBINED_UNIFORM:'q25vl7b-combined-uniform-e3-step9876',
  COMBINED_BALANCED:'q25vl7b-combined-balanced-e3-step9876',
  NB256_UNIFORM:'q25vl7b-nb256-uniform_s1-step1208',
});

const NB256_MODELS = Object.freeze([
  ['q25vl7b-nb256-frozen','Frozen · NB256','frozen',null],
  ['q25vl7b-nb256-single_only_s1-step1208','Single-only · S1','single_only_s1',20261122],
  ['q25vl7b-nb256-single_only_s2-step1208','Single-only · S2','single_only_s2',20261124],
  ['q25vl7b-nb256-multi_only_s1-step1208','Multi-only · S1','multi_only_s1',20261122],
  ['q25vl7b-nb256-multi_only_s2-step1208','Multi-only · S2','multi_only_s2',20261124],
  ['q25vl7b-nb256-uniform_s1-step1208','Uniform · S1','uniform_s1',20261122],
  ['q25vl7b-nb256-uniform_s2-step1208','Uniform · S2','uniform_s2',20261124],
  ['q25vl7b-nb256-balanced_s1-step1208','Balanced · S1','balanced_s1',20261122],
  ['q25vl7b-nb256-balanced_s2-step1208','Balanced · S2','balanced_s2',20261124],
  ['q25vl7b-nb256-single_replay-step1208','Single-replay · NB256','single_replay',20261122],
  ['q25vl7b-nb256-multi_replay-step1208','Multi-replay · NB256','multi_replay',20261122],
]);

// Client routing metadata only. Availability and token limits still come from /health.
export const MODEL_REGISTRY = Object.freeze({
  [UI_MODEL_IDS.V04]:Object.freeze({shortName:'SSRC v04',backbone:'Qwen3-VL-4B',endpoint:'/infer',imageMin:1,imageMax:1,tokenLimits:[32]}),
  [UI_MODEL_IDS.EXTENDED]:Object.freeze({shortName:'Extended 4B',backbone:'Qwen3-VL-4B',endpoint:'/infer',imageMin:1,imageMax:1,tokenLimits:[64,128]}),
  [UI_MODEL_IDS.M7]:Object.freeze({shortName:'M7 QLoRA 7B',backbone:'Qwen2.5-VL-7B',endpoint:'/infer-multi',imageMin:2,imageMax:4,tokenLimits:[96]}),
  'q25vl7b-combined-uniform-e3-step9876':Object.freeze({shortName:'Combined Uniform E3',backbone:'Qwen2.5-VL-7B',endpoint:'/infer-combined',imageMin:1,imageMax:4,tokenLimits:[96],strategy:'combined_uniform',checkpoint:'E3 · 9876',trainingSeed:null}),
  'q25vl7b-combined-balanced-e3-step9876':Object.freeze({shortName:'Combined Balanced E3',backbone:'Qwen2.5-VL-7B',endpoint:'/infer-combined',imageMin:1,imageMax:4,tokenLimits:[96],strategy:'combined_balanced',checkpoint:'E3 · 9876',trainingSeed:null}),
  'q25vl7b-m7-text-nb136-seed1-step1208':Object.freeze({shortName:'M7 Text · NB136',backbone:'Qwen2.5-VL-7B',endpoint:'catalog-only',imageMin:null,imageMax:null,tokenLimits:[],strategy:'m7_text',checkpoint:'NB136 · 1208',trainingSeed:20261122,researchOnly:true}),
  'q25vl7b-q2-nb136-seed1-step1208':Object.freeze({shortName:'Q2 · NB136',backbone:'Qwen2.5-VL-7B',endpoint:'catalog-only',imageMin:null,imageMax:null,tokenLimits:[],strategy:'q2',checkpoint:'NB136 · 1208',trainingSeed:20261122,researchOnly:true}),
  'q3vl4b-combined-uniform-e2-step6584':Object.freeze({shortName:'Combined Uniform E2',backbone:'Qwen3-VL-4B',endpoint:'catalog-only',imageMin:null,imageMax:null,tokenLimits:[],strategy:'combined_uniform',checkpoint:'E2 · 6584',trainingSeed:20261124,researchOnly:true}),
  'q3vl4b-combined-balanced-e2-step6584':Object.freeze({shortName:'Combined Balanced E2',backbone:'Qwen3-VL-4B',endpoint:'catalog-only',imageMin:null,imageMax:null,tokenLimits:[],strategy:'combined_balanced',checkpoint:'E2 · 6584',trainingSeed:20261124,researchOnly:true}),
  ...Object.fromEntries(NB256_MODELS.map(([modelId,shortName,strategy,trainingSeed])=>[
    modelId,Object.freeze({shortName,backbone:'Qwen2.5-VL-7B',endpoint:'/infer-combined',imageMin:1,imageMax:4,
      tokenLimits:[96],strategy,checkpoint:strategy==='frozen'?'NB256 · Frozen':'NB256 · 1208',trainingSeed,
      researchOnly:true}),
  ])),
});

export function expectedInferenceMode(modelId) {
  const model=MODEL_REGISTRY[modelId];
  if (!model || model.endpoint==='catalog-only') return null;
  if (modelId===UI_MODEL_IDS.V04) return 'SSRC_V04';
  if (modelId===UI_MODEL_IDS.EXTENDED) return 'EXTENDED_DEMO';
  if (modelId===UI_MODEL_IDS.M7) return 'M7_MULTI_IMAGE_DEMO';
  if (modelId==='q25vl7b-nb256-frozen') return 'NB256_FROZEN_RESEARCH';
  if (modelId.startsWith('q25vl7b-nb256-')) return 'NB256_MATCHED_DEV';
  if (model.endpoint==='/infer-combined') return 'COMBINED_7B_E3';
  return null;
}

export function researchCapabilities(healthPayload,imageCount) {
  if(healthPayload?.status!=='ready'||!Array.isArray(healthPayload?.capabilities?.models))return [];
  const advertised=new Map(healthPayload.capabilities.models.map(model=>[model?.model_id,model]));
  const candidates=[...new Map([...uiModelCapabilities(healthPayload),
    ...Object.entries(MODEL_REGISTRY).filter(([,item])=>item.endpoint==='/infer-combined')
      .map(([model_id,item])=>({model_id,label:item.shortName,enabled:advertised.get(model_id)?.enabled===true,
        image_min:item.imageMin,image_max:item.imageMax,max_new_tokens:[96]}))]
      .map(model=>[model.model_id,model])).values()];
  return candidates
    .filter(model=>{
      const server=advertised.get(model.model_id);
      return server?.enabled===true&&model.enabled&&Number.isInteger(imageCount)&&validateImageCount(model,imageCount)&&
        Number.isInteger(server.image_min)&&Number.isInteger(server.image_max)&&imageCount>=server.image_min&&imageCount<=server.image_max;
    })
    .map(model=>({ ...model, ...MODEL_REGISTRY[model.model_id],
      max_new_tokens:model.max_new_tokens.filter(value=>MODEL_REGISTRY[model.model_id].tokenLimits.includes(value)&&advertised.get(model.model_id).max_new_tokens?.includes(value)) }))
    .filter(model=>model.max_new_tokens.length>0);
}

export function backendForUiChoice(group, tokens, models) {
  if(group!=='m7'&&group!=='qwen4b'||group==='m7'&&tokens!==96)return null;
  const id = group === 'm7' ? UI_MODEL_IDS.M7 : tokens === 32 ? UI_MODEL_IDS.V04 : UI_MODEL_IDS.EXTENDED;
  const model = modelForSession(models, id);
  if (!model?.enabled || !model.max_new_tokens.includes(group === 'm7' ? 96 : tokens)) return null;
  return model;
}

export function modelGroup(modelId) { return modelId === UI_MODEL_IDS.M7 ? 'm7' : 'qwen4b'; }

export function uiModelCapabilities(healthPayload) {
  const advertised = Array.isArray(healthPayload?.capabilities?.models)
    ? healthPayload.capabilities.models : [];
  const byId = new Map(advertised.map(item=>[item?.model_id,item]));
  const v04 = byId.get('s3-v04-4b');
  const extended = byId.get('s3-extended-4b');
  const m7 = byId.get(UI_MODEL_IDS.M7);
  const legacyLimits = Array.isArray(healthPayload?.capabilities?.max_new_tokens)
    ? healthPayload.capabilities.max_new_tokens.filter(value=>[32,64,128].includes(value)) : [32];
  return [
    {model_id:UI_MODEL_IDS.V04,label:'Qwen3-VL-4B · SSRC v04',enabled:v04 ? v04.enabled === true : true,
      image_min:1,image_max:1,max_new_tokens:[32]},
    {model_id:UI_MODEL_IDS.EXTENDED,label:'Qwen3-VL-4B · Extended',enabled:extended ? extended.enabled === true : healthPayload?.capabilities?.extended_demo===true,
      image_min:1,image_max:1,max_new_tokens:legacyLimits.filter(value=>value===64||value===128)},
    {model_id:UI_MODEL_IDS.M7,label:'M7 QLoRA 7B · Multi-image',enabled:m7?.enabled === true,
      image_min:2,image_max:4,max_new_tokens:[96],verification_status:m7?.verification_status || 'DISABLED'},
    ...[
      UI_MODEL_IDS.COMBINED_UNIFORM,UI_MODEL_IDS.COMBINED_BALANCED,UI_MODEL_IDS.NB256_UNIFORM,
    ].map(modelId=>{
      const known=MODEL_REGISTRY[modelId],server=byId.get(modelId);
      return {model_id:modelId,label:known.shortName,enabled:server?.enabled===true,
        image_min:known.imageMin,image_max:known.imageMax,max_new_tokens:known.tokenLimits,
        verification_status:server?.verification_status||'NOT_VERIFIED'};
    }),
  ];
}

export function modelForSession(models, modelId) {
  return models.find(model=>model.model_id===modelId) || null;
}

export function validateImageCount(model, count) {
  return Number.isInteger(count) && count >= model.image_min && count <= model.image_max;
}
