// Isolated localhost only: no personal profile, account, database or payment calls.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
const {chromium}=createRequire(import.meta.url)(process.env.STAYSEE_PLAYWRIGHT_MODULE||'playwright');
const base=process.env.STAYSEE_APPROVAL_FIXTURE_URL||'http://localhost:5186';
assert.equal(new URL(base).hostname,'localhost');
const red=process.argv.includes('--red'),results=[];
let blocked=0,fontsBlocked=0;
const browser=await chromium.launch({headless:true,executablePath:process.env.STAYSEE_BROWSER_PATH});
try{
 await mkdir('output/robokassa-recurring-approval',{recursive:true});
 for(const width of red?[390]:[390,1280]){
  const context=await browser.newContext({viewport:{width,height:width===390?844:1000},isMobile:width===390,hasTouch:width===390});
  await context.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin===new URL(base).origin&&route.request().method()==='GET')return route.continue();if(['fonts.googleapis.com','fonts.gstatic.com'].includes(url.hostname))fontsBlocked++;else blocked++;return route.abort();});
  const page=await context.newPage();page.setDefaultTimeout(1500);
  const fresh=async()=>{await page.goto(`${base}/tests/browser/subscription-approval.html`);await page.locator('#tools').waitFor();};
  const pay=()=>page.getByRole('button',{name:'Перейти к оплате',exact:true});
  const manage=async(mode)=>{await fresh();await page.locator('#manage-tab').click();await page.locator(`#mode-${mode}`).click();};
  const stop=()=>page.getByRole('button',{name:'Отключить автопродление',exact:true});
  const tests=[
   ['empty consent blocks payment',async()=>{await fresh();assert.ok(await pay().isDisabled());assert.equal(await page.locator('[data-recurring-consent]').isChecked(),false);}],
   ['addon changes first payment only',async()=>{await fresh();await page.getByRole('checkbox').first().check();assert.match(await page.locator('[data-first-payment]').innerText(),/2\s*880/);assert.match(await page.locator('[data-recurring-payment]').innerText(),/2\s*490/);}],
   ['acceptance contains displayed terms and pinned offer',async()=>{await fresh();assert.match(await page.getByRole('link',{name:/Оферта, редакция/}).getAttribute('href'),/^https:\/\/stayseeai\.online\/offer-v1\.8-[a-f0-9]{12}\.html$/);assert.match(await page.locator('section').innerText(),/Полный расчёт/);await page.locator('[data-recurring-consent]').check();await pay().click();await page.waitForFunction(()=>document.querySelector('#checkout-calls').textContent==='1');const value=JSON.parse(await page.locator('#acceptance').innerText())[0];assert.equal(value.planId,'basic');assert.equal(value.offerVersion,'1.8');assert.equal(value.offerHash.length,64);assert.match(value.recurringText,/2\s*490/);}],
   ['plan switch resets consent',async()=>{await fresh();await page.locator('[data-recurring-consent]').check();await page.locator('#premium').click();assert.ok(await pay().isDisabled());assert.equal(await page.locator('[data-recurring-consent]').isChecked(),false);assert.match(await page.locator('[data-recurring-payment]').innerText(),/4\s*900/);}],
   ['adding and removing voice resets consent',async()=>{await fresh();await page.locator('[data-recurring-consent]').check();await page.getByRole('checkbox').first().check();assert.ok(await pay().isDisabled());await page.locator('[data-recurring-consent]').check();await page.getByRole('checkbox').first().uncheck();assert.ok(await pay().isDisabled());}],
   ['pending checkout ignores double click',async()=>{await fresh();await page.locator('#mode-pending').click();await page.locator('[data-recurring-consent]').check();await pay().evaluate(el=>{el.click();el.click();});await page.waitForFunction(()=>document.querySelector('#checkout-calls').textContent==='1');assert.ok(await page.getByRole('button',{name:'Подготавливаем оплату…'}).isDisabled());await page.locator('#resolve').click();}],
   ['checkout error never says paid',async()=>{await fresh();await page.locator('#mode-fail').click();await page.locator('[data-recurring-consent]').check();await pay().click();await page.getByRole('alert').waitFor();assert.doesNotMatch(await page.getByRole('alert').innerText(),/оплачено|тариф активирован/i);assert.ok(await pay().isEnabled());}],
   ['failed cancellation retains renewal',async()=>{await manage('fail');await stop().click();await page.getByRole('alert').waitFor();assert.equal(await page.locator('section [role=status]').innerText(),'Автопродление включено');assert.ok(await page.locator('[data-next-charge]').isVisible());}],
   ['negative confirmation is not cancellation',async()=>{await manage('negative');await stop().click();await page.getByRole('alert').waitFor();assert.equal(await page.locator('section [role=status]').innerText(),'Автопродление включено');}],
   ['pending cancellation changes only after confirmation',async()=>{await manage('pending');await stop().evaluate(el=>{el.click();el.click();});await page.getByRole('button',{name:'Отключаем…'}).waitFor();assert.equal(await page.locator('#cancel-calls').innerText(),'1');assert.equal(await page.locator('section [role=status]').innerText(),'Автопродление включено');await page.locator('#resolve').click();await page.waitForFunction(()=>document.querySelector('section [role=status]').textContent==='Автопродление отключено');assert.match(await page.locator('section').innerText(),/31 декабря 2026.*15:00.*МСК/);assert.equal(await page.locator('[data-next-charge]').count(),0);}],
  ];
  for(const [name,run] of tests){try{await run();results.push({width,name,pass:true});}catch(error){results.push({width,name,pass:false,error:String(error)});}}
  if(!red)for(const theme of ['Тёмная','Светлая','Туман']){
   await fresh();await page.getByRole('button',{name:theme,exact:true}).click();
   for(const view of ['checkout','manage']){
    await page.locator(`#${view}-tab`).click();await page.locator('section').waitFor();
    assert.ok(await page.locator('[data-preview-label]').isVisible());assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'horizontal overflow');
    await page.locator('#tools').evaluate(el=>{el.style.display='none';});await page.screenshot({path:`output/robokassa-recurring-approval/${view}-${width}-${theme}.png`,fullPage:true});await page.locator('#tools').evaluate(el=>{el.style.display='';});
   }
  }
  await context.close();
 }
 const failures=results.filter(item=>!item.pass);
 await writeFile('output/robokassa-recurring-approval/browser-results.json',JSON.stringify({results,blocked,fontsBlocked},null,2));
 console.log(JSON.stringify({total:results.length,failures,blocked,fontsBlocked},null,2));
 if(red)assert.ok(failures.length>0,'must demonstrate missing behavior');else assert.equal(failures.length,0);
 assert.equal(blocked,0,'no non-fixture traffic allowed');
}finally{await browser.close();}
