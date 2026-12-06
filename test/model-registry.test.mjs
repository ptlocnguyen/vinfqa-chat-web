import test from 'node:test';
import assert from 'node:assert/strict';
import {UI_MODEL_IDS,MODEL_REGISTRY,modelForSession,researchCapabilities,uiModelCapabilities,validateImageCount} from '../assets/model-registry.mjs';

test('legacy health keeps S3 usable and M7 disabled',()=>{
  const models=uiModelCapabilities({capabilities:{max_new_tokens:[32,64,128],extended_demo:true}});
  assert.deepEqual(models[0].max_new_tokens,[32]);assert.deepEqual(models[1].max_new_tokens,[64,128]);assert.equal(models[2].enabled,false);
});
test('server capability is authoritative for M7 availability',()=>{
  const models=uiModelCapabilities({capabilities:{max_new_tokens:[32],models:[
    {model_id:'s3-v04-4b',enabled:true},{model_id:'m7-7b-nb136',enabled:true,verification_status:'VERIFIED'}]}});
  assert.equal(modelForSession(models,UI_MODEL_IDS.M7).model_id,UI_MODEL_IDS.M7);
  assert.equal(validateImageCount(models[2],2),true);assert.equal(validateImageCount(models[2],4),true);
  assert.equal(validateImageCount(models[2],1),true);assert.equal(validateImageCount(models[2],0),false);assert.equal(validateImageCount(models[2],5),false);
});
test('Chat exposes only the three approved Combined routes when Gateway advertises them',()=>{
  const ids=[UI_MODEL_IDS.COMBINED_UNIFORM,UI_MODEL_IDS.COMBINED_BALANCED,UI_MODEL_IDS.NB256_UNIFORM];
  const models=uiModelCapabilities({capabilities:{max_new_tokens:[32],models:[
    ...ids.map((model_id,index)=>({model_id,enabled:index!==1,image_min:1,image_max:4,max_new_tokens:[96]})),
  ]}});
  for(const id of ids){const model=modelForSession(models,id);assert.ok(model);assert.equal(model.enabled,id!==UI_MODEL_IDS.COMBINED_BALANCED);assert.deepEqual(model.max_new_tokens,[96]);assert.equal(model.image_max,4);}
  assert.equal(modelForSession(models,'q25vl7b-nb256-balanced_s1-step1208'),null,'other research arms do not become Chat choices');
});
test('unknown model IDs fail closed instead of silently selecting v04',()=>{
  const models=uiModelCapabilities(null);
  assert.equal(modelForSession(models,'unknown-model'),null);
});
test('artifact-only catalog records cannot become Lab inference choices',()=>{
  const payload={status:'ready',capabilities:{models:[
    {model_id:'s3-v04-4b',enabled:true,image_min:1,image_max:1,max_new_tokens:[32]},
    {model_id:'q3vl4b-combined-uniform-e2-step6584',enabled:true,image_min:1,image_max:4,max_new_tokens:[96]},
    {model_id:'q25vl7b-m7-text-nb136-seed1-step1208',enabled:true,image_min:1,image_max:4,max_new_tokens:[96]},
  ]}};
  assert.equal(MODEL_REGISTRY['q3vl4b-combined-uniform-e2-step6584'].endpoint,'catalog-only');
  assert.equal(MODEL_REGISTRY['q25vl7b-m7-text-nb136-seed1-step1208'].endpoint,'catalog-only');
  assert.equal(MODEL_REGISTRY['q25vl7b-q2-nb136-seed1-step1208'].endpoint,'catalog-only');
  assert.deepEqual(researchCapabilities(payload,2).map(item=>item.model_id),[]);
});
