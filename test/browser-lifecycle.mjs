import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml'};
const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  const file=resolve(root,'.'+(path==='/'?'/index.html':path));
  if(!file.startsWith(root+sep)){res.writeHead(403).end();return;}
  try{res.setHeader('Content-Type',mime[extname(file)]||'application/octet-stream');res.end(await readFile(file));}
  catch{res.writeHead(404).end();}
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
let browser;
try{
  browser=await chromium.launch({channel:'chrome',headless:true});
  const context=await browser.newContext({viewport:{width:1365,height:800}});
  await context.addInitScript(()=>{window.turnstile={render:(el,options)=>{window.__mockWidget=options;el.textContent='Turnstile mock';return 'mock';},reset:()=>{},remove:()=>{}};});
  await context.route('https://challenges.cloudflare.com/**',route=>route.abort());
  let backendState='Sleeping',wakeCalls=0,inferenceCalls=0,readinessChecks=0;
  await context.route('https://vinfqa-public-gateway.ptlocnguyen.workers.dev/**',route=>{
    const url=new URL(route.request().url());
    if(url.pathname==='/health')return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({status:'ready',capabilities:{max_new_tokens:[32,64,128],extended_demo:true,models:[
      {model_id:'s3-v04-4b',enabled:true,image_min:1,image_max:1,max_new_tokens:[32]},
      {model_id:'s3-extended-4b',enabled:true,image_min:1,image_max:1,max_new_tokens:[64,128]},
      {model_id:'m7-7b-nb136',enabled:true,image_min:2,image_max:4,max_new_tokens:[96]},
    ]}})});
    if(url.pathname==='/backend-status'){
      if(url.searchParams.get('verify')==='1'){readinessChecks++;backendState='Ready';}
      const backend=backendState==='Running'?{status:'NOT_VERIFIED',reason:'model_endpoint_not_checked',space_status:'Running',checked_at:new Date().toISOString()}
        :{status:backendState,space_status:backendState==='Ready'?'Running':undefined,checked_at:new Date().toISOString()};
      return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({model_id:url.searchParams.get('model_id'),backend})});
    }
    if(url.pathname==='/quota')return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({status:'available',remaining_seconds:290,base_seconds:300})});
    if(url.pathname==='/backend/wake'){
      wakeCalls++;assert.equal(route.request().method(),'POST');
      assert.match(route.request().postData()||'',/model_id/);assert.match(route.request().postData()||'',/turnstile/);
      const modelId=['s3-v04-4b','m7-7b-nb136','s3-extended-4b'].find(id=>route.request().postData().includes(id));
      backendState='WakeRequested';return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({status:'OK',model_id:modelId,backend:{status:'WakeRequested',reason:'wake_requested',space_status:'Sleeping',wake_requested_at:new Date().toISOString(),checked_at:new Date().toISOString()}})});
    }
    if(url.pathname.startsWith('/infer')){inferenceCalls++;return route.abort();}
    return route.abort();
  });
  const base=`http://127.0.0.1:${server.address().port}`;
  const chat=await context.newPage();const errors=[];chat.on('pageerror',error=>errors.push(error.message));
  await chat.goto(base);await chat.locator('#backendWake').waitFor({state:'visible'});
  const shortcut=await chat.locator('#newChat > span:nth-child(2)').boundingBox();
  const shortcutHint=await chat.locator('#newChat .kbd').boundingBox();
  assert.ok(shortcut.x+shortcut.width<=shortcutHint.x+1,'Ctrl+K hint must not overlap the new-chat label');
  assert.deepEqual(await chat.locator('.token-option').evaluateAll(nodes=>nodes.filter(node=>!node.hidden).map(node=>node.innerText.trim())),['32']);
  await chat.locator('.attachment-menu > summary').click();await chat.locator('#loadSampleImages').click();
  await chat.locator('.selected-image-card').first().waitFor();await chat.locator('#questionInput').fill('Giá trị tháng 2 là bao nhiêu?');
  assert.equal(await chat.locator('#sendButton').isDisabled(),true);
  await chat.locator('#openVerification').click();await chat.waitForFunction(()=>window.__mockWidget);
  await chat.evaluate(()=>window.__mockWidget.callback('mock-verified-token'));
  await chat.locator('#backendWake').click();
  await chat.waitForFunction(()=>document.querySelector('#backendWarningText')?.textContent.includes('Đã gửi yêu cầu đánh thức'));
  assert.equal(await chat.locator('#questionInput').inputValue(),'Giá trị tháng 2 là bao nhiêu?');
  assert.equal(await chat.locator('#imageChip img').count(),1);
  assert.equal(await chat.locator('#sendButton').isDisabled(),true);
  assert.equal(wakeCalls,1);assert.equal(inferenceCalls,0);
  backendState='Running';await chat.reload();
  await chat.waitForFunction(()=>document.querySelector('#backendLifecycleStatus')?.dataset.state==='ready');
  assert.equal(await chat.locator('#backendComposerWarning').isHidden(),true);
  assert.equal(await chat.locator('#backendVerify').count(),0);
  assert.equal(readinessChecks,1);
  await chat.locator('.system-menu > summary').click();
  await chat.getByRole('button',{name:'Kiểm tra lại backend'}).click();
  await chat.waitForFunction(()=>document.querySelector('#backendLifecycleStatus')?.dataset.state==='ready');
  await chat.waitForFunction(()=>document.querySelector('#backendStatusCheckResult')?.textContent.includes('Không gửi inference.'));
  assert.match(await chat.locator('#backendStatusCheckResult').innerText(),/Không gửi inference/);
  assert.equal(readinessChecks,2);assert.equal(inferenceCalls,0);
  await chat.locator('.system-menu > summary').click();
  await chat.setViewportSize({width:390,height:844});
  await chat.locator('.system-menu > summary').click();
  await chat.waitForFunction(()=>{const rect=document.querySelector('#backendStatusCheck')?.getBoundingClientRect();return rect&&rect.left>=0&&rect.right<=innerWidth;});
  const statusButton=await chat.locator('#backendStatusCheck').boundingBox();
  assert.ok(statusButton&&statusButton.x>=0&&statusButton.x+statusButton.width<=390,'Status check stays visible on mobile');
  await chat.setViewportSize({width:1365,height:800});
  chat.on('dialog',dialog=>dialog.accept());
  await chat.locator('.model-menu > summary').click();
  await chat.getByRole('button',{name:/Extended 4B/}).click();
  assert.deepEqual(await chat.locator('.token-option').evaluateAll(nodes=>nodes.filter(node=>!node.hidden).map(node=>node.innerText.trim())),['64','128']);
  await chat.close();

  backendState='Sleeping';const lab=await context.newPage();lab.on('pageerror',error=>errors.push(error.message));
  await lab.goto(`${base}/research.html`);
  await lab.locator('#sampleDisclosure summary').click();await lab.locator('[data-scenario="chart-a-feb"]').click();
  await lab.locator('#researchBackendWake').waitFor({state:'visible'});
  const question=await lab.locator('.research-trial textarea').first().inputValue();
  await lab.locator('#researchVerify').click();await lab.waitForFunction(()=>window.__mockWidget);
  await lab.evaluate(()=>window.__mockWidget.callback('mock-verified-token'));
  await lab.locator('#researchBackendWake').click();
  await lab.getByText('Bộ ảnh và các lượt thử được giữ nguyên',{exact:false}).waitFor();
  assert.equal(await lab.locator('.research-trial textarea').first().inputValue(),question);
  assert.equal(await lab.locator('.research-image').count(),1);
  assert.equal(wakeCalls,2);assert.equal(inferenceCalls,0);
  backendState='Running';await lab.reload();await lab.locator('#sampleDisclosure summary').click();await lab.locator('[data-scenario="chart-a-feb"]').click();
  await lab.waitForFunction(()=>document.querySelector('#researchBackend')?.dataset.state==='ready');
  assert.equal(await lab.locator('#researchBackendHint').isHidden(),true);
  assert.equal(await lab.locator('#researchBackendVerify').count(),0);
  assert.equal(readinessChecks,3);assert.equal(inferenceCalls,0);
  assert.deepEqual(errors,[]);
  console.log('Lifecycle browser mock PASS: Chat and Lab wake once, keep drafts/images, send no inference.');
}finally{await browser?.close();server.close();}
