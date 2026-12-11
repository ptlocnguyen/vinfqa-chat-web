import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {MODEL_REGISTRY,researchCapabilities} from '../assets/model-registry.mjs';
import {makeResearchForm,checkedResult} from '../assets/research-core.mjs';
import {safeProvenance} from '../assets/conversation-export.mjs';

const catalog=JSON.parse(await readFile(new URL('../assets/research-registry.v1.json',import.meta.url)));
const id='q25vl7b-combined-uniform-e3-step9876';
test('catalog keeps research inventory distinct from Gateway capability',()=>{
  assert.equal(catalog.registry_version,'research-2026-12-06-v5');
  assert.equal(catalog.models.filter(item=>item.model_id.startsWith('q25vl7b-nb256-')).length,11);
  assert.equal(catalog.protocols.some(protocol=>protocol.id==='nb256-matched-dev-v1'),true);
  const nb256=catalog.models.filter(item=>item.model_id.startsWith('q25vl7b-nb256-'));
  assert.ok(nb256.every(item=>item.protocol_id==='nb256-matched-dev-v1'));
  assert.ok(nb256.every(item=>MODEL_REGISTRY[item.model_id]?.researchOnly===true));
  assert.ok(nb256.filter(item=>item.artifact_verification?.adapter_file_sha256_verified_locally).length===10);
  assert.ok(nb256.filter(item=>item.status==='RESEARCH_ONLY'&&!item.artifact_verification?.adapter_file_sha256_verified_locally).length===1);
  assert.ok(nb256.filter(item=>item.status==='ARTIFACT_VERIFIED').every(item=>
    item.artifact_repo==='ptlocnguyen/vinfqa-nb256-private-artifacts'&&item.artifact_revision==='92f045df709605167517f8937ac8aac7f3b3e4bb'));
  assert.ok(nb256.filter(item=>item.status==='RESEARCH_ONLY').every(item=>
    item.artifact_repo===null&&item.artifact_revision===null));
  const protocol=catalog.protocols.find(item=>item.id==='nb256-matched-dev-v1');
  assert.equal(protocol.max_new_tokens,96);
  assert.equal(protocol.max_input_tokens,3072);
  assert.equal(protocol.input_overflow,'reject');
  assert.equal(protocol.image_order,'preserve_input_order');
  assert.equal(catalog.models.find(item=>item.model_id===id).adapter_sha256,
    'cbf4855bc3f8fb19a6943c17febeb3cc4064aa3fad5760038c284ebca9f520e3');
  assert.equal(MODEL_REGISTRY[id].endpoint,'/infer-combined');
  const paused={status:'ready',capabilities:{models:[{model_id:id,enabled:false,image_min:1,image_max:4,max_new_tokens:[96]}]}};
  assert.equal(researchCapabilities(paused,2).some(item=>item.model_id===id),false);
  paused.capabilities.models[0].enabled=true;
  assert.equal(researchCapabilities(paused,2).find(item=>item.model_id===id).max_new_tokens[0],96);
});
test('Combined Lab request remains tab-only and checks output identity',()=>{
  const file=new File([new Uint8Array([1,2,3])],'one.png',{type:'image/png'});
  const trial={modelId:id,maxNewTokens:96,question:'Tổng?'};
  const packet=makeResearchForm(trial,[{file},{file}],'mock-turnstile');
  assert.equal(packet.endpoint,'/infer-combined');
  assert.equal(packet.body.getAll('images').length,2);
  assert.equal(packet.body.get('conversation_id'),null);
  const payload={status:'INFERENCE_COMPLETED',answer:'42',provenance:{status:'INFERENCE_COMPLETED',
    inference_mode:'COMBINED_7B_E3',model_id:id,verification_status:'VERIFIED',
    requested_max_new_tokens:96,max_new_tokens:96,output_tokens:2,image_count:2}};
  assert.equal(checkedResult(payload,trial,2)?.answer,'42');
  assert.equal(checkedResult(payload,trial,3),null);
  const nbId='q25vl7b-nb256-uniform_s1-step1208';
  const nbTrial={...trial,modelId:nbId};
  const nbPayload={...payload,provenance:{...payload.provenance,model_id:nbId,inference_mode:'NB256_MATCHED_DEV',
    runtime_fingerprint:'a'.repeat(64),artifact_manifest_sha256:'b'.repeat(64)}};
  assert.equal(checkedResult(nbPayload,nbTrial,2)?.answer,'42');
  assert.equal(safeProvenance(nbPayload.provenance).runtime_fingerprint,'a'.repeat(64));
  assert.equal(safeProvenance(nbPayload.provenance).artifact_manifest_sha256,'b'.repeat(64));
  assert.equal(checkedResult(payload,nbTrial,2),null);
  assert.equal(checkedResult(nbPayload,trial,2),null);
  assert.equal(checkedResult({...nbPayload,provenance:{...nbPayload.provenance,inference_mode:'COMBINED_7B_E3'}},nbTrial,2),null);
  for(const [result,selected] of [[payload,trial],[nbPayload,nbTrial]]){
    const {model_id,...withoutId}=result.provenance;
    assert.equal(checkedResult({...result,provenance:withoutId},selected,2),null);
    assert.equal(checkedResult({...result,provenance:{...result.provenance,model_id:'wrong-model'}},selected,2),null);
  }
});
