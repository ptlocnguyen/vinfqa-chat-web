import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css'};
const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  const file=resolve(root,'.'+path);
  if(!file.startsWith(root+sep)){res.writeHead(403).end();return;}
  try{res.setHeader('Content-Type',mime[extname(file)]||'application/octet-stream');res.end(await readFile(file));}
  catch{res.writeHead(404).end();}
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const base=`http://127.0.0.1:${server.address().port}`;
const screenshots=process.env.VISUAL_QA_DIR;
if(screenshots)await mkdir(screenshots,{recursive:true});
let browser;
try{
  browser=await chromium.launch({channel:'chrome',headless:true});
  const page=await browser.newPage({viewport:{width:1365,height:860}});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  let adminStatus=403;let wakeCalls=0;let readinessChecks=0;let healthStatus='ready';
  await page.route('https://vinfqa-public-gateway.ptlocnguyen.workers.dev/**',route=>{
    const path=new URL(route.request().url()).pathname;
    if(path==='/health')return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({status:healthStatus,capabilities:{models:[
      {model_id:'s3-v04-4b',enabled:true,max_new_tokens:[32]},
      {model_id:'s3-extended-4b',enabled:true,max_new_tokens:[64,128]},
      {model_id:'m7-7b-nb136',enabled:false,max_new_tokens:[96]},
      ...['q25vl7b-combined-uniform-e3-step9876','q25vl7b-combined-balanced-e3-step9876','q25vl7b-nb256-uniform_s1-step1208'].map(model_id=>({model_id,enabled:true,image_min:1,image_max:4,max_new_tokens:[96]})),
    ],max_new_tokens:[32,64,128]}})});
if(path==='/admin/overview')return route.fulfill({status:adminStatus,contentType:'application/json',body:adminStatus===200?JSON.stringify({status:'OK',checked_at:'2026-12-01T00:00:00Z',gateway_status:'ready',quota:{status:'available',remaining_seconds:200,total_seconds:300,checked_at:'2026-12-01T00:00:00Z'},backends:{'s3-v04-4b':{status:'NOT_VERIFIED',space_id:'v04',space_status:'Running',space_stage:'RUNNING'},'s3-extended-4b':{status:'Sleeping',space_id:'extended',space_status:'Sleeping',space_stage:'SLEEPING'},'m7-7b-nb136':{status:'Sleeping',space_id:'extended',space_status:'Sleeping',space_stage:'SLEEPING'}},capabilities:{models:[{model_id:'s3-v04-4b',enabled:true,image_min:1,image_max:1,max_new_tokens:[32]}]},inference_drain:{status:'DRAINED',active_leases:0,lease_expires_at:null},deployment:{maintenance:{extended:false,m7:false,combined:false,nb256:true},worker_version_id:'12345678-1234-4234-8234-123456789abc',extended_backend_revision:'a'.repeat(40),gateway_source_revision:null,persistence_v3_write_enabled:true},logs:{status:'SANITIZED_DIAGNOSTICS',events:[{timestamp:'2026-12-01T00:00:00Z',model_id:'s3-v04-4b',http_status:502,code:'UPSTREAM_FAILURE',request_id:'12345678-1234-4234-8234-123456789abc'}]}}):'{}'});
    if(path==='/backend-status'){
      const requestUrl=new URL(route.request().url());
      assert.equal(requestUrl.searchParams.get('verify'),'1');
      readinessChecks++;
      return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({model_id:requestUrl.searchParams.get('model_id'),backend:{status:'Ready',checked_at:new Date().toISOString()}})});
    }
    if(path==='/admin/backend/wake'){
      wakeCalls++;assert.equal(route.request().method(),'POST');
      const modelId=route.request().postDataJSON().model_id;
      return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({status:'OK',model_id:modelId,backend:{status:'Ready'}})});
    }
    return route.abort();
  });
  await page.goto(`${base}/models.html`);
  await page.getByText('Capabilities đã đọc từ Gateway.').waitFor();
  assert.equal(await page.locator('#modelCards article').count(),24);
  assert.equal(await page.locator('#modelCards details.research-artifact-details').count(),18);
  const artifactDetails=page.locator('#modelCards details.research-artifact-details').first();
  assert.equal(await artifactDetails.evaluate(node=>node.open),false);
  await artifactDetails.locator('summary').click();
  assert.equal(await artifactDetails.evaluate(node=>node.open),true);
  assert.match(await artifactDetails.innerText(),/Adapter SHA-256/);
  assert.equal(await page.locator('#modelCards').getByText('RESEARCH_ONLY · không mở suy luận').count(),5);
  assert.equal(await page.locator('#modelCards').getByText('M7 QLoRA 7B').count(),1);
  for(const name of ['Combined Uniform E3','Combined Balanced E3','Uniform · S1']){
    const card=page.locator('#modelCards article').filter({has:page.getByRole('heading',{name,exact:true})});
    assert.match(await card.locator('small').innerText(),/1–4 ảnh; giữ nguyên thứ tự ảnh/);
  }
  const v04Card=page.locator('#modelCards article').filter({has:page.getByRole('heading',{name:'SSRC v04',exact:true})});
  assert.match(await v04Card.locator('small').innerText(),/Một ảnh cố định/);
  assert.equal(await page.locator('.research-origin-new').evaluate(node=>getComputedStyle(node).color),'rgb(231, 188, 104)');
  assert.equal(await page.locator('.research-origin-historical').evaluate(node=>getComputedStyle(node).color),'rgb(114, 207, 174)');
  assert.equal(await page.locator('.platform-sources a').count(),4);
  healthStatus='paused';await page.reload();
  await page.getByText('Gateway đang tạm dừng').waitFor();
  assert.equal(await page.getByText('Chưa khả dụng theo Gateway').count(),6);
  healthStatus='ready';
  assert.equal(await page.locator('.platform-nav a[href="./admin.html"]').isVisible(),false);
  await page.goto(`${base}/admin.html`);
  await page.getByText('Cần đăng nhập').waitFor();
  assert.equal(await page.locator('#adminContent').isVisible(),false);
  assert.equal(await page.locator('#adminSignIn a').isVisible(),true);
  await page.evaluate(()=>sessionStorage.setItem('vinfqa.auth.tab-session',JSON.stringify({access_token:'fixture.jwt',refresh_token:'fixture-refresh',expires_at:Math.floor(Date.now()/1000)+3600})));
  await page.reload();await page.getByText('không có quyền Admin').waitFor();
  assert.equal(await page.locator('.platform-nav a[href="./admin.html"]').isVisible(),false);
  adminStatus=200;await page.reload();await page.getByText('Đã xác minh quyền Admin').waitFor();
  await page.locator('.platform-nav a[href="./admin.html"]').waitFor({state:'visible'});
  assert.match(await page.locator('#adminBackends').innerText(),/Space Extended · Sleeping/);
  assert.match(await page.locator('#adminBackends').innerText(),/M7 QLoRA 7B: Đang ngủ/);
  assert.match(await page.locator('#adminGateway').innerText(),/Gateway: ready/);
  assert.match(await page.locator('#adminQuota').innerText(),/200 \/ 300 giây/);
  assert.match(await page.locator('#adminDeployment').innerText(),/aaaaaaaa/);
  assert.match(await page.locator('#adminDrain').innerText(),/DRAINED · 0 active leases/);
  assert.match(await page.locator('#adminDeployment').innerText(),/maintenance nb256\s+ON/);
  assert.doesNotMatch(await page.locator('#adminDeployment').innerText(),/\[object Object\]/);
  assert.match(await page.locator('#adminRegistry').innerText(),/SSRC v04/);
  assert.match(await page.locator('#adminEvents').innerText(),/UPSTREAM_FAILURE/);
  const readinessResponse=page.waitForResponse(response=>response.url().includes('/backend-status?')&&response.url().includes('verify=1'));
  await page.getByRole('button',{name:'Kiểm tra endpoint'}).click();await readinessResponse;
  assert.equal(readinessChecks,1);
  const wakeResponse=page.waitForResponse(response=>response.url().endsWith('/admin/backend/wake'));
  await page.getByRole('button',{name:'Đánh thức Space Extended'}).click();await wakeResponse;
  await page.getByText('Đã xác minh quyền Admin').waitFor();
  assert.equal(wakeCalls,1);
  if(screenshots)await page.screenshot({path:`${screenshots}/platform-admin-desktop-mock.png`,fullPage:true});
  await page.setViewportSize({width:375,height:812});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.getByRole('link',{name:'Models',exact:true}).click();
  await page.getByText('Capabilities đã đọc từ Gateway.').waitFor();
  await page.locator('.platform-nav a[href="./admin.html"]').waitFor({state:'visible'});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.getByRole('button',{name:'Chế độ sáng'}).click();
  assert.equal(await page.locator('html').evaluate(node=>node.classList.contains('theme-light')),true);
  await page.reload();
  assert.equal(await page.locator('html').evaluate(node=>node.classList.contains('theme-light')),true);
  if(screenshots)await page.screenshot({path:`${screenshots}/platform-models-mobile-mock.png`,fullPage:true});
  assert.deepEqual(errors,[]);
  console.log('Platform browser mock PASS: model cards, Admin 401/403/200 UI, desktop/mobile; no GPU.');
}finally{await browser?.close();server.close();}
