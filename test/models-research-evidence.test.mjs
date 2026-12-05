import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const evidence=JSON.parse(await readFile(new URL('../assets/research-results.v1.json',import.meta.url),'utf8'));

test('published research chart uses a bounded, sourced offline DEV evidence record',()=>{
  assert.equal(evidence.evidence_id,'NB252-FROZEN-MATCHED-DEV-1208');
  assert.equal(evidence.evaluation_scope,'DEV_EXPLORATORY_NOT_BLIND');
  assert.match(evidence.source_archive_sha256,/^[a-f0-9]{64}$/);
  assert.match(evidence.summary_sha256,/^[a-f0-9]{64}$/);
  assert.equal(evidence.sample_counts.single,1410);
  assert.equal(evidence.sample_counts.multi,882);
  assert.equal(evidence.sample_counts.macro,2292);
  assert.equal(evidence.arms.length,5);
  assert.ok(evidence.arms.every(arm=>['NEW_INFERENCE','HISTORICAL_PREDICTIONS'].includes(arm.origin)));
  assert.ok(evidence.arms.every(arm=>['single','multi','macro'].every(key=>
    Number.isFinite(arm[key])&&arm[key]>=0&&arm[key]<=1)));
  assert.ok(evidence.caveats.some(text=>text.includes('không phải TEST mù')));
  assert.ok(evidence.caveats.some(text=>text.includes('không phải kết quả inference trực tuyến')));
});
