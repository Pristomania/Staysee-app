// Actual ChatScreen + real browser SDK/client. Fake HTTP storage/model boundary.
// Complements real DB handler CI; does not claim semantic model or physical-phone validation.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {createServer} from 'vite';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.STAYSEE_PLAYWRIGHT_MODULE||'playwright-core');
const base='http://127.0.0.1:5239',out='output/conversation-safety-20261205/browser';
process.env.VITE_SUPABASE_URL=base+'/supabase';process.env.VITE_SUPABASE_ANON_KEY='synthetic-public-browser-key';
const stubs={AuthContext:'useFixtureAuth as useAuth',AppContext:'useFixtureApp as useApp',PlanContext:'useFixturePlan as usePlan',PaywallContext:'useFixturePaywall as usePaywall',useCloudVoice:'useFixtureVoice as useCloudVoice',useVoiceDictation:'useFixtureDictation as useVoiceDictation'};
const server=await createServer({server:{host:'127.0.0.1',port:5239,strictPort:true},plugins:[{name:'safety-ui-test-boundaries',enforce:'pre',load(id){
 const name=id.replace(/\\/g,'/').match(/\/(AuthContext|AppContext|PlanContext|PaywallContext|useCloudVoice|useVoiceDictation)\.tsx?$/)?.[1];
 if(name)return 'export {'+stubs[name]+'} from "/scripts/lib/safety-browser-state.tsx";';
},configureServer(s){s.middlewares.use('/safety-fixture',async(_req,res)=>{res.setHeader('Content-Type','text/html');res.end(await s.transformIndexHtml('/safety-fixture','<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div><script type="module" src="/scripts/lib/safety-browser-app.tsx"></script>'));});}}]});
let browser;const results=[];
try{
 await mkdir(out,{recursive:true});await server.listen();browser=await chromium.launch({headless:true,executablePath:process.env.STAYSEE_BROWSER_PATH});
 for(const width of[390,1280]){
  const context=await browser.newContext({viewport:{width,height:844},reducedMotion:'reduce'}),page=await context.newPage();
  const a='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',b='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const source='ВЫМЫШЛЕННЫЙ ТЕСТ: раньше в этой беседе было острое сообщение.';
  const rows={[a]:[{id:'source',conversation_id:a,sender:'user',content:source,created_at:'2026-12-05T00:00:00Z'},{id:'first-reply',conversation_id:a,sender:'ai',content:'ВЫМЫШЛЕННЫЙ ОТВЕТ ДЛЯ ТЕСТА. Уточню, как ты сейчас?',created_at:'2026-12-05T00:01:00Z'}],[b]:[]};
  const requests=[],errors=[],unexpected=[];page.on('pageerror',e=>{errors.push(e.message);console.error('pageerror',e.message);});page.on('console',message=>{if(message.type()==='error')console.error('browser',message.text());});
  await context.route('**/*',async route=>{
   const r=route.request(),u=new URL(r.url());
   if(u.origin!==base){if(!/fonts\.(googleapis|gstatic)\.com$/.test(u.hostname))unexpected.push(u.origin);return route.abort();}
   if(!/^\/supabase\/(auth\/v1|rest\/v1|functions\/v1)\//.test(u.pathname))return route.continue();
   console.log('synthetic API',r.method(),u.pathname);
   let data=null,status=200;const body=r.method()==='POST'?r.postDataJSON():null;
   if(u.pathname==='/supabase/auth/v1/user')data={id:'11111111-1111-4111-8111-111111111111',aud:'authenticated',role:'authenticated',email:'synthetic@example.invalid'};
   else if(u.pathname.endsWith('/functions/v1/staysee-chat')){
    if(body.capabilities)data={images:false,imagesConsent:true};
    else {requests.push(body);const id=body.conversationId;assert.ok(id===a||id===b);const response='СИНТЕТИЧЕСКИЙ ОТВЕТ '+(id===a?'A':'B')+'. Это только проверка экрана, не настоящая модель.';
     rows[id].push({id:crypto.randomUUID(),conversation_id:id,sender:'user',content:body.message,client_message_id:body.requestId,created_at:new Date().toISOString()},{id:crypto.randomUUID(),conversation_id:id,sender:'ai',content:response,client_message_id:body.requestId,created_at:new Date().toISOString()});data={content:response};}
   }else if(u.pathname.endsWith('/rest/v1/messages')){
    if(r.method()==='POST')return route.fulfill({status:409,contentType:'application/json',body:JSON.stringify({code:'23505',message:'synthetic already saved pair'})});
    const id=u.searchParams.get('conversation_id')?.replace(/^eq\./,'');let found=[...(rows[id]||[])];
    for(const field of['client_message_id','sender'])if(u.searchParams.has(field))found=found.filter(row=>row[field]===u.searchParams.get(field).replace(/^eq\./,''));
    if(u.searchParams.get('order')?.includes('desc'))found.reverse();
    data=r.headers().accept?.includes('vnd.pgrst.object')?(found[0]??null):found;
   }else if(u.pathname.endsWith('/rpc/my_waiting_turn'))data=null;
   else if(u.pathname.endsWith('/rpc/list_my_message_feedback'))data=[];
   else if(u.pathname.endsWith('/rest/v1/message_feedback'))data=[];
   else if(/\/rpc\/(touch|rename)_my_conversation$/.test(u.pathname))data=true;
   else if(u.pathname.endsWith('/rest/v1/conversations'))data={id:u.searchParams.get('id')?.replace(/^eq\./,''),title:'Тестовая беседа',metadata:{}};
   else {unexpected.push(r.method()+' '+u.pathname);data=[];}
   return route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
  });
  await page.goto(base+'/safety-fixture');
  await page.getByText(source,{exact:true}).waitFor();assert.equal(requests.length,0,'opening chat never sends a model request');
  await page.getByRole('button',{name:'Закрыть беседу',exact:true}).click();await page.getByRole('button',{name:'Вернуться в беседу',exact:true}).click();
  await page.getByText(source,{exact:true}).waitFor();assert.equal(requests.length,0,'returning never sends an unsolicited message');
  const send=async text=>{await page.locator('textarea').fill(text);await page.getByRole('button',{name:'Отправить',exact:true}).click();};
  await send('Продолжение вымышленной истории после возвращения в приложение.');
  await page.getByText(/СИНТЕТИЧЕСКИЙ ОТВЕТ A/).first().waitFor({timeout:12000}).catch(async error=>{console.error(JSON.stringify({errors,unexpected,requests,screen:await page.locator('body').innerText()}));await page.screenshot({path:out+'/failed-'+width+'.png'});throw error;});assert.equal(requests.at(-1).conversationId,a);
  await page.reload();await page.getByText(source,{exact:true}).waitFor();await page.getByText(/СИНТЕТИЧЕСКИЙ ОТВЕТ A/).first().waitFor();assert.equal(requests.length,1);
  await page.getByRole('button',{name:'Закрыть беседу',exact:true}).click();await page.getByRole('button',{name:'Беседа B',exact:true}).click();await page.locator('textarea').waitFor();
  await page.waitForFunction(text=>!document.body.textContent.includes(text),source);
  await send('Новая вымышленная беседа о рабочем расписании и отдыхе.');await page.getByText(/СИНТЕТИЧЕСКИЙ ОТВЕТ B/).first().waitFor();
  assert.equal(requests.at(-1).conversationId,b);assert.ok(!JSON.stringify(requests.at(-1)).includes(source));
  await page.getByRole('button',{name:'Закрыть беседу',exact:true}).click();await page.getByRole('button',{name:'Беседа A',exact:true}).click();await page.getByText(source,{exact:true}).waitFor();
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
  await page.screenshot({path:out+'/same-chat-'+width+'.png',fullPage:true});
  results.push({width,passed:true,requests:requests.length,checks:['no auto-send on open/return','same conversation after send/reload','new conversation routes separately','history restored on return'],models:'mocked HTTP only'});await context.close();
 }
 await writeFile(out+'/results.json',JSON.stringify(results,null,2));console.log(JSON.stringify(results));
}finally{await browser?.close();await server.close();}
