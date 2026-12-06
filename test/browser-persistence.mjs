import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';

const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const names=['khu-vuc-a','khu-vuc-b','khu-vuc-c','khu-vuc-d'];
const images=await Promise.all(names.map(async name=>{
  const bytes=await readFile(resolve(root,'assets/samples/'+name+'.png'));
  return {bytes,sha256:createHash('sha256').update(bytes).digest('hex'),mime_type:'image/png',byte_size:bytes.length};
}));
const userId='11111111-1111-4111-8111-111111111111';
const conversationId='22222222-2222-4222-8222-222222222222';
const imageSetId='33333333-3333-4333-8333-333333333333';
const manifest=images.map((item,index)=>({position:index+1,sha256:item.sha256,mime_type:item.mime_type,byte_size:item.byte_size}));
const stored=images.map((item,index)=>({...manifest[index],
  storage_path:userId+'/'+conversationId+'/'+imageSetId+'/'+(index+1)+'.png'}));
const conversation={id:conversationId,title:'Bốn khu vực',pinned:false,title_version:0,
  model_id:'m7-7b-nb136',max_new_tokens:96,
  image_set:{id:imageSetId,state:'ready',expected_count:4,images:stored},
  messages:[
    {id:'44444444-4444-4444-8444-444444444444',role:'user',content:'Tổng là bao nhiêu?',
      metadata:{image_count:4,image_manifest:manifest}},
    {id:'55555555-5555-4555-8555-555555555555',role:'assistant',content:'85',
      metadata:{model_id:'m7-7b-nb136',inference_mode:'M7_MULTI_IMAGE_DEMO',max_new_tokens:96}},
  ]};
let writeEnabled=true;
const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml'};
const server=createServer(async(req,res)=>{
  const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
  const file=resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
  if(!file.startsWith(root+sep)){res.writeHead(403).end();return;}
  try{res.setHeader('Content-Type',mime[extname(file)]||'application/octet-stream');res.end(await readFile(file));}
  catch{res.writeHead(404).end();}
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const origin='http://127.0.0.1:'+server.address().port;
let browser;
try{
  browser=await chromium.launch({channel:'chrome',headless:true});
  const context=await browser.newContext({viewport:{width:1366,height:768}});
  await context.addInitScript(({userId})=>{
    sessionStorage.setItem('vinfqa.auth.tab-session',JSON.stringify({
      access_token:'browser-mock-token',refresh_token:'browser-mock-refresh',
      expires_at:Math.floor(Date.now()/1000)+3600,user:{id:userId,email:'a@example.test'}}));
    window.turnstile={render:()=>0,reset:()=>{},remove:()=>{}};
  },{userId});
  await context.route('https://challenges.cloudflare.com/**',route=>route.abort());
  await context.route('https://vinfqa-public-gateway.ptlocnguyen.workers.dev/**',async route=>{
    const url=new URL(route.request().url());
    let data;
    if(url.pathname==='/history'&&route.request().method()==='GET')data={status:'OK',persistence_v3:true,persistence_v3_write:writeEnabled,conversations:[conversation]};
    else if(url.pathname==='/history/'+conversationId&&route.request().method()==='PATCH'){
      const patch=route.request().postDataJSON();
      conversation.title=patch.title||conversation.title;conversation.pinned=patch.pinned??conversation.pinned;
      conversation.title_version++;data={status:'OK',conversation:{title:conversation.title,pinned:conversation.pinned,title_version:conversation.title_version}};
    }else if(url.pathname==='/health')data={status:'ready',capabilities:{extended_demo:true,max_new_tokens:[32,64,128],
      persistence:{version:3,m7_text:true,m7_images:true,cloud_management:true},
      models:[{model_id:'s3-v04-4b',enabled:true},{model_id:'s3-extended-4b',enabled:true},{model_id:'m7-7b-nb136',enabled:true}]}};
    else if(url.pathname==='/backend-status')data={model_id:url.searchParams.get('model_id'),backend:{status:'Ready',checked_at:new Date().toISOString()}};
    else if(url.pathname==='/quota')data={status:'available',remaining_seconds:250,base_seconds:300,checked_at:new Date().toISOString()};
    else if(url.pathname==='/admin/overview')return route.fulfill({status:403,contentType:'application/json',body:JSON.stringify({code:'ADMIN_FORBIDDEN'})});
    else throw Error('Unexpected Gateway '+url.pathname);
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});
  });
  await context.route('https://szgktielbhaiwknapffq.supabase.co/storage/**',async route=>{
    const path=decodeURIComponent(new URL(route.request().url()).pathname);
    const position=Number(path.match(/\/([1-4])\.png$/)?.[1]);
    if(!position){await route.fulfill({status:404});return;}
    await route.fulfill({status:200,contentType:'image/png',body:images[position-1].bytes});
  });
  const page=await context.newPage();const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(origin,{waitUntil:'domcontentloaded'});
  await page.locator('.chat-item.active').getByText('Cuộc trò chuyện mới').waitFor();
  assert.equal(await page.locator('#saveImage').isChecked(),true);
  await page.locator('#imageInput').setInputFiles(resolve(root,'assets/samples/khu-vuc-a.png'));
  await page.waitForFunction(()=>!document.querySelector('#saveImageOption').hidden);
  await page.locator('details.attachment-menu > summary').click();
  assert.equal(await page.locator('#saveImage').isChecked(),true);
  await page.locator('#saveImage').uncheck();
  assert.equal(await page.locator('#saveImage').isChecked(),false);
  await page.locator('#imageChip .remove-image').click();
  assert.equal(await page.locator('#saveImage').isChecked(),false);
  await page.locator('#newChat').click();
  assert.equal(await page.locator('#saveImage').isChecked(),true);
  await page.locator('.chat-item').filter({hasText:'Bốn khu vực'}).click();
  await page.waitForFunction(()=>document.querySelectorAll('.session-image-gallery .session-image-context').length===4);
  await page.locator('.session-gallery-disclosure > summary').click();
  assert.equal(await page.locator('.session-image-context').count(),4);
  await page.locator('.session-image-context').nth(2).click();
  assert.equal(await page.locator('#imageViewer').evaluate(node=>node.open),true);
  await page.locator('#closeImageViewer').click();
  const originalUrl=await page.locator('.session-image-context img').first().getAttribute('src');
  await page.locator('#newChat').click();
  assert.equal(await page.locator('#saveImage').isChecked(),true);
  await page.locator('.chat-item').filter({hasText:'Bốn khu vực'}).click();
  await page.waitForFunction(()=>document.querySelectorAll('.session-image-context').length===4);
  assert.notEqual(await page.locator('.session-image-context img').first().getAttribute('src'),originalUrl);
  const out=process.env.VISUAL_QA_DIR;
  if(out){await mkdir(out,{recursive:true});await page.screenshot({path:resolve(out,'persistence-desktop-dark.png')});}
  await page.getByRole('button',{name:'Thao tác hội thoại: Bốn khu vực'}).click();
  await page.getByRole('menuitem',{name:'Ghim',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.chat-title')?.textContent.includes('◆'));
  page.once('dialog',dialog=>dialog.accept('Tên đồng bộ'));
  await page.getByRole('button',{name:'Thao tác hội thoại: Bốn khu vực'}).click();
  await page.getByRole('menuitem',{name:'Đổi tên',exact:true}).click();
  await page.getByText('Tên đồng bộ').first().waitFor();
  await page.locator('#themeToggle').click();
  if(out)await page.screenshot({path:resolve(out,'persistence-desktop-light.png')});
  await page.setViewportSize({width:390,height:844});
  await page.waitForFunction(()=>document.querySelector('#sidebar').getBoundingClientRect().right<=1);
  if(out)await page.screenshot({path:resolve(out,'persistence-mobile-light.png')});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
  writeEnabled=false;
  await page.reload({waitUntil:'domcontentloaded'});
  await page.locator('.chat-item.active').getByText('Cuộc trò chuyện mới').waitFor();
  await page.locator('#openSidebar').click();
  await page.locator('.chat-item').filter({hasText:'Tên đồng bộ'}).click();
  await page.waitForFunction(()=>document.querySelector('#composerFootnote')?.textContent.includes('lượt mới chỉ giữ trong tab'));
  assert.equal(await page.locator('.chat-item').filter({hasText:'Tên đồng bộ'}).count(),1);
  writeEnabled=true;
  conversation.image_set=null;
  await page.reload({waitUntil:'domcontentloaded'});
  await page.locator('.chat-item.active').getByText('Cuộc trò chuyện mới').waitFor();
  await page.locator('#openSidebar').click();
  await page.locator('.chat-item').filter({hasText:'Tên đồng bộ'}).click();
  await page.getByText('Chọn lại đúng bộ ảnh gốc').first().waitFor();
  const files=names.map(name=>resolve(root,'assets/samples/'+name+'.png'));
  await page.locator('#imageInput').setInputFiles([...files].reverse());
  await page.getByText('Ảnh 1 không khớp manifest').first().waitFor();
  await page.locator('#imageInput').setInputFiles(files);
  await page.waitForFunction(()=>document.querySelectorAll('.session-image-context').length===4);
  assert.equal(await page.locator('#errorNotice').isVisible(),false);
  await page.waitForTimeout(150);
  if(out)await page.screenshot({path:resolve(out,'persistence-restored-originals-mobile-light.png')});
  assert.deepEqual(errors,[]);
  console.log('Persistence browser mock PASS: four ordered private images, viewer, cloud pin/rename, desktop/mobile, dark/light; no GPU.');
}finally{await browser?.close();await new Promise(done=>server.close(done));}
