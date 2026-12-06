import test from 'node:test';
import assert from 'node:assert/strict';
import {backendStatus} from '../assets/platform-api.mjs';

test('backend readiness verification is an explicit read-only query flag',async()=>{
  const original=globalThis.fetch;const urls=[];const modelId='s3-v04-4b';
  globalThis.fetch=async(url,options)=>{urls.push({url:String(url),options});return Response.json({model_id:modelId,backend:{status:'Ready'}});};
  try{
    await backendStatus('https://gateway.test',modelId,1000);
    await backendStatus('https://gateway.test',modelId,1000,{verifyEndpoint:true});
    assert.equal(new URL(urls[0].url).searchParams.has('verify'),false);
    assert.equal(new URL(urls[1].url).searchParams.get('verify'),'1');
    assert.equal(urls[1].options.method,'GET');
    assert.equal(urls[1].options.credentials,'omit');
  }finally{globalThis.fetch=original;}
});
