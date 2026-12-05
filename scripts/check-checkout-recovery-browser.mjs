// Local isolated browser only. All external traffic and non-GET traffic blocked.
import assert from'node:assert/strict';import{createRequire}from'node:module';import{mkdir}from'node:fs/promises';
const require=createRequire(import.meta.url),{chromium}=require(process.env.STAYSEE_PLAYWRIGHT_MODULE||'playwright');
const base=process.env.STAYSEE_UI_FIXTURE_URL||'http://127.0.0.1:5211';assert.ok(['localhost','127.0.0.1'].includes(new URL(base).hostname));
const browser=await chromium.launch({headless:true,executablePath:process.env.STAYSEE_BROWSER_PATH});
try{
 await mkdir('output/checkout-recovery',{recursive:true});
 for(const width of[360,390,1280]){
  const context=await browser.newContext({viewport:{width,height:844},hasTouch:width===390,isMobile:width===390});let external=0;
  await context.route('**/*',route=>{const r=route.request(),u=new URL(r.url());if(u.origin===new URL(base).origin&&r.method()==='GET')return route.continue();external++;return route.abort();});
  const page=await context.newPage();await page.goto(base+'/tests/browser/checkout-recovery.html');
  await page.getByRole('button',{name:'Продолжить оплату',exact:true}).waitFor();
  assert.match(await page.getByRole('link',{name:'staysee_ai@mail.ru'}).getAttribute('href'),/^mailto:staysee_ai@mail.ru\?subject=/,'the resumable card shows the support address');
  for(const size of[100,115,130])for(const theme of['deep','light','mist']){
   await page.getByRole('button',{name:theme,exact:true}).click();
   await page.evaluate(size=>{document.documentElement.style.fontSize=size+'%';},size);
   const resume=await page.getByRole('button',{name:'Продолжить оплату',exact:true}).boundingBox();
   assert.ok(resume);
   assert.equal(await page.getByRole('button',{name:'Проверить оплату',exact:true}).count(),0,'the card offers no check-payment button');
   assert.ok(resume.height>=44,'touch target remains usable');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   assert.equal(await page.locator('section button').evaluateAll(nodes=>nodes.some(n=>n.scrollWidth>n.clientWidth||n.scrollHeight>n.clientHeight)),false,'full labels fit without clipping');
   const colors=await page.locator('section button').evaluateAll(nodes=>nodes.map(n=>getComputedStyle(n).color));
   const themedColor={deep:'rgb(201, 169, 110)',light:'rgb(30, 26, 22)',mist:'rgb(154, 172, 186)'}[theme];
   assert.ok(colors.every(color=>color===themedColor),`recovery actions follow the selected ${theme} palette`);
  }
  await page.screenshot({path:`output/checkout-recovery/resumable-${width}.png`,fullPage:true});
  await page.evaluate(()=>{document.documentElement.style.fontSize='100%';});
  assert.equal(await page.evaluate(()=>window.checkoutFixture.reads)>0,true);assert.equal(await page.evaluate(()=>window.checkoutFixture.resumes),0,'discovery never auto-resumes');
  await page.getByRole('button',{name:'Продолжить оплату',exact:true}).click();assert.equal(await page.evaluate(()=>window.checkoutFixture.submits),1);
  await page.getByRole('button',{name:'checking',exact:true}).click();await page.getByRole('link',{name:'напишите в поддержку'}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Продолжить оплату',exact:true}).count(),0);
  assert.match(await page.getByRole('link',{name:'напишите в поддержку'}).getAttribute('href'),/^mailto:staysee_ai@mail.ru\?subject=/);
  assert.match(await page.locator('section').innerText(),/20 минут/);
  for(const theme of['deep','light','mist']){await page.getByRole('button',{name:theme,exact:true}).click();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.screenshot({path:`output/checkout-recovery/checking-${width}-${theme}.png`,fullPage:true});}
  await page.getByRole('button',{name:'closed',exact:true}).click();await page.waitForFunction(()=>window.checkoutFixture.closed>0);assert.equal(await page.locator('section').count(),0);
  await page.getByRole('button',{name:'failed-handoff',exact:true}).click();await page.getByRole('button',{name:'Продолжить оплату',exact:true}).click();
  await page.waitForTimeout(500);assert.equal(await page.getByRole('link',{name:'напишите в поддержку'}).count(),1,'handoff error must remain actionable after metadata reload');
  await page.getByRole('button',{name:'return',exact:true}).click();await page.getByRole('button',{name:'К беседам',exact:true}).waitFor();assert.equal(await page.evaluate(()=>window.checkoutFixture.submits),0,'return never automatically submits');
  await page.getByRole('button',{name:'expiring',exact:true}).click();await page.getByRole('button',{name:'Продолжить оплату',exact:true}).waitFor();
  await page.waitForFunction(()=>window.checkoutFixture.closed>0,undefined,{timeout:10000});
  assert.equal(await page.getByRole('button',{name:'Продолжить оплату',exact:true}).count(),0,'verified expired order disappears without manual reload');
  assert.equal(await page.evaluate(()=>window.checkoutFixture.submits),0,'expiry refresh never pays');
  await page.getByRole('button',{name:'expiry-unknown',exact:true}).click();await page.getByRole('button',{name:'Продолжить оплату',exact:true}).waitFor();
  await page.getByRole('link',{name:'напишите в поддержку'}).waitFor({timeout:10000});
  assert.equal(await page.getByRole('button',{name:'Продолжить оплату',exact:true}).count(),0,'unknown payment cannot be retried');
  assert.equal(await page.evaluate(()=>window.checkoutFixture.closed),0,'timeout alone never announces cancellation');
  console.log(JSON.stringify({width,passed:true,blockedExternalRequests:external}));await context.close();
 }
}finally{await browser.close();}
