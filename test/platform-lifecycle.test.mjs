import test from 'node:test';
import assert from 'node:assert/strict';
import {backendStatusLabel,canSubmitForBackendVerification,formatWaitElapsed,isBackendWaiting,nextStartupPollMs} from '../assets/platform-lifecycle.mjs';

test('startup polling is bounded and never wakes a sleeping Space by itself',()=>{
  assert.equal(nextStartupPollMs('WakeRequested',0),5000);
  assert.equal(nextStartupPollMs('Starting',0),5000);
  assert.equal(nextStartupPollMs('Starting',13),15000);
  assert.equal(nextStartupPollMs('Starting',14),null);
  assert.equal(nextStartupPollMs('Sleeping',0),null);
  for(const state of ['Sleeping','Ready','Unavailable','NOT_VERIFIED'])
    assert.equal(nextStartupPollMs(state,0),null);
});

test('lifecycle state labels distinguish a queued wake from actual startup and elapsed time is clock based',()=>{
  assert.equal(isBackendWaiting('WakeRequested'),true);assert.equal(isBackendWaiting('Starting'),true);
  assert.equal(isBackendWaiting('Sleeping'),false);
  assert.equal(backendStatusLabel('Unavailable','startup_timeout'),'Khởi động quá thời gian chờ');
  assert.equal(backendStatusLabel('Unavailable','space_paused'),'Space đang Pause');
  assert.equal(formatWaitElapsed('2026-12-06T00:00:00.000Z',Date.parse('2026-12-06T00:01:05.000Z')),'1 phút 5 giây');
});

test('unknown model endpoint can only be checked by an explicit user request while its Space is Running',()=>{
  assert.equal(canSubmitForBackendVerification('Ready',{}),true);
  assert.equal(canSubmitForBackendVerification('NOT_VERIFIED',{reason:'model_endpoint_not_checked',space_status:'Running'}),true);
  assert.equal(canSubmitForBackendVerification('NOT_VERIFIED',{reason:'runtime_access_not_verified',space_status:'Running'}),false);
  assert.equal(canSubmitForBackendVerification('NOT_VERIFIED',{reason:'model_endpoint_not_checked',space_status:'Sleeping'}),false);
  assert.equal(canSubmitForBackendVerification('Starting',{}),false);
});
