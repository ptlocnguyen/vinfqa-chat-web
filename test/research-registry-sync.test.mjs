import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const frontend=JSON.parse(await readFile(new URL('../assets/research-registry.v1.json',import.meta.url),'utf8'));
const backend=JSON.parse(await readFile(new URL('../../vinfqa-s3-qlora-extended-space/research_registry.v1.json',import.meta.url),'utf8'));

test('frontend and backend research registries are byte-equivalent in parsed content',()=>{
  assert.deepEqual(frontend,backend);
});

test('six NB256 artifacts are Hub-verified at one immutable private revision; unavailable arms stay locked',()=>{
  const nb=frontend.models.filter(row=>row.model_id.startsWith('q25vl7b-nb256-'));
  const uploaded=nb.filter(row=>row.artifact_verification?.hub_readback_sha256_verified===true);
  assert.equal(nb.length,11);
  assert.equal(uploaded.length,6);
  assert.equal(new Set(uploaded.map(row=>row.artifact_revision)).size,1);
  assert.equal(new Set(uploaded.map(row=>row.artifact_repo)).size,1);
  assert.ok(uploaded.every(row=>row.status==='ARTIFACT_VERIFIED'&&row.artifact_manifest_sha256));
  const unavailable=nb.filter(row=>!uploaded.includes(row));
  assert.equal(unavailable.length,5);
  assert.ok(unavailable.every(row=>row.status==='RESEARCH_ONLY'&&row.artifact_revision===null));
});
