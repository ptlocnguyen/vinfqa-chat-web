import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';

const frontend=JSON.parse(await readFile(new URL('../assets/research-registry.v1.json',import.meta.url),'utf8'));
const frontendRegistryHash=createHash('sha256').update(JSON.stringify(frontend)).digest('hex');
let backend;
try {
  backend=JSON.parse(await readFile(new URL('../../vinfqa-s3-qlora-extended-space/research_registry.v1.json',import.meta.url),'utf8'));
} catch(error) {
  if(error.code!=='ENOENT') throw error;
}

test('frontend and backend research registries are byte-equivalent in parsed content',()=>{
  if(backend) assert.deepEqual(frontend,backend);
  else assert.equal(frontendRegistryHash,'72db85d7b7bc91862db3c3ff8a43d1d599699b29ae4a761105fdbb64bd974d00');
});

test('ten NB256 adapters are Hub-verified at one immutable private revision; Frozen remains gated',()=>{
  const nb=frontend.models.filter(row=>row.model_id.startsWith('q25vl7b-nb256-'));
  const uploaded=nb.filter(row=>row.artifact_verification?.hub_readback_sha256_verified===true);
  assert.equal(nb.length,11);
  assert.equal(uploaded.length,10);
  assert.equal(new Set(uploaded.map(row=>row.artifact_revision)).size,1);
  assert.equal(new Set(uploaded.map(row=>row.artifact_repo)).size,1);
  assert.ok(uploaded.every(row=>row.status==='ARTIFACT_VERIFIED'&&row.artifact_manifest_sha256));
  const unavailable=nb.filter(row=>!uploaded.includes(row));
  assert.equal(unavailable.length,1);
  assert.ok(unavailable.every(row=>row.status==='RESEARCH_ONLY'&&row.artifact_revision===null));
});

test('NB221 4B E2 and NB242 M7-text artifacts are pinned but remain catalog-only',()=>{
  const staged=frontend.models.filter(row=>[
    'q3vl4b-combined-uniform-e2-step6584',
    'q3vl4b-combined-balanced-e2-step6584',
    'q25vl7b-m7-text-nb136-seed1-step1208',
    'q25vl7b-q2-nb136-seed1-step1208',
  ].includes(row.model_id));
  assert.equal(staged.length,4);
  assert.ok(staged.every(row=>row.status==='ARTIFACT_VERIFIED'));
  assert.ok(staged.every(row=>row.artifact_verification?.hub_readback_sha256_verified===true));
  assert.ok(staged.every(row=>/^[0-9a-f]{40}$/.test(row.artifact_revision)));
  assert.ok(staged.every(row=>/^[0-9a-f]{64}$/.test(row.artifact_manifest_sha256)));
  assert.ok(staged.every(row=>row.image_min===null&&row.image_max===null));
  assert.equal(new Set(staged.filter(row=>row.backbone==='Qwen/Qwen3-VL-4B-Instruct').map(row=>row.artifact_revision)).size,1);
  assert.equal(frontend.models.find(row=>row.model_id==='q3vl4b-combined-uniform-e2-step6584').base_revision,
    'ebb281ec70b05090aa6165b016eac8ec08e71b17');
  assert.equal(frontend.models.find(row=>row.model_id==='q25vl7b-m7-text-nb136-seed1-step1208').optimizer_step,1208);
});
