import test from 'node:test';
import assert from 'node:assert/strict';
import {parseResearchArchive,summarizeResearchArchive} from '../assets/research-archive.mjs';

const fixture=()=>JSON.stringify({format:'vinfqa-research-workspace-v1',exported_at:'2026-12-02T00:00:00Z',
  images:[{order:1,sha256:'a'.repeat(64),size_bytes:128}],trials:[
    {id:'11111111-1111-4111-8111-111111111111',model_id:'s3-v04-4b',max_new_tokens:32,status:'PASS',assessment:'INCORRECT',question:'Giá trị?',reference_answer:'24',answer:'20',notes:'Sai số',wall_seconds:2.1,provenance:{output_tokens:3}},
    {id:'22222222-2222-4222-8222-222222222222',model_id:'s3-v04-4b',max_new_tokens:32,status:'ERROR',assessment:'NOT_ASSESSED',question:'Lần 2',answer:'',error_code:'UPSTREAM_TIMEOUT'},
  ]});
test('Lab import keeps ordered image manifest and manual assessment without trusting client evidence',()=>{
  const report=parseResearchArchive(fixture());
  assert.equal(report.trust,'CLIENT_EDITABLE_NOT_BENCHMARK');
  assert.deepEqual(report.images.map(item=>item.sha256),['a'.repeat(64)]);
  assert.deepEqual(summarizeResearchArchive(report),{total:2,completed:1,errors:1,assessed:1,correct:0,incorrect:1,partial:0,median_wall_seconds:2.1});
});
test('Lab import rejects malformed, oversized and unsupported reports; redacts credential-shaped text',()=>{
  assert.throws(()=>parseResearchArchive('{'));
  assert.throws(()=>parseResearchArchive(' '.repeat(512001)));
  const bad=JSON.parse(fixture());bad.images[0].sha256='wrong';assert.throws(()=>parseResearchArchive(JSON.stringify(bad)));
  bad.images[0].sha256='a'.repeat(64);bad.trials[0].model_id='unknown';assert.throws(()=>parseResearchArchive(JSON.stringify(bad)));
  const data=JSON.parse(fixture());data.trials[0].notes='Bearer abc.defghi secret';
  assert.equal(parseResearchArchive(JSON.stringify(data)).trials[0].notes.includes('abc.defghi'),false);
});
