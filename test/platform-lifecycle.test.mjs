import test from 'node:test';
import assert from 'node:assert/strict';
import {nextStartupPollMs} from '../assets/platform-lifecycle.mjs';

test('startup polling is bounded and never wakes a sleeping Space by itself',()=>{
  assert.equal(nextStartupPollMs('Starting',0),20000);
  assert.equal(nextStartupPollMs('Starting',29),20000);
  assert.equal(nextStartupPollMs('Starting',30),null);
  for(const state of ['Sleeping','Ready','Unavailable','NOT_VERIFIED'])
    assert.equal(nextStartupPollMs(state,0),null);
});
