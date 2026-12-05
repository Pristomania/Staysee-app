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
  for(const size of[100,115,130])for(const theme of['deep','light','mist']){
   await page.getByRole('button',{name:theme,exact:true}).click();
   await page.evaluate(size=>{document.documentElement.style.fontSize=size+'%';},size);
   const resume=await page.getByRole('button',{name:'Продолжить оплату',exact:true}).boundingBox();
   const check=await page.getByRole('button',{name:'Проверить оплату',exact:true}).boundingBox();
   assert.ok(resume&&check);
   assert.ok(Math.abs(resume.y-check.y)<1,`actions share one row at ${width}/${size}/${theme}`);
   assert.ok(Math.abs(resume.height-check.height)<1,'equal action heights');
   assert.ok(Math.abs(resume.width-check.width)<1,'equal action widths');
   assert.ok(resume.height>=44&&check.height>=44,'touch targets remain usable');
   assert.ok(resume.x+resume.width<=check.x,'actions never overlap');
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
  console.log(JSON.stringify({width,passed:true,blockedExternalRequests:external}));await context.close();
 }
}finally{await browser.close();}
