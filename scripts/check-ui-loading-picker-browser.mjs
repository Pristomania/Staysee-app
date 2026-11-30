// Isolated Edge regression runner: localhost fixtures only, no person's profile.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';

const require=createRequire(import.meta.url);
const {chromium}=require(process.env.STAYSEE_PLAYWRIGHT_MODULE||'playwright');
const base=process.env.STAYSEE_UI_FIXTURE_URL||'http://localhost:5186';
assert.ok(['localhost','127.0.0.1','[::1]'].includes(new URL(base).hostname),'fixtures must be loopback-only');
const red=process.argv.includes('--red');
const browser=await chromium.launch({headless:true,executablePath:process.env.STAYSEE_BROWSER_PATH,ignoreDefaultArgs:['--hide-scrollbars']});
let blocked=0;
let fontsBlocked=0;
try{
 await mkdir('output/ui-loading-picker',{recursive:true});
 for(const width of red?[1280]:[1280,390]){
  const context=await browser.newContext({viewport:{width,height:width===390?844:900},hasTouch:width===390,isMobile:width===390});
  await context.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(url.origin===new URL(base).origin&&route.request().method()==='GET')return route.continue();
   if(['fonts.googleapis.com','fonts.gstatic.com'].includes(url.hostname))fontsBlocked++;else blocked++;
   return route.abort();
  });
  const page=await context.newPage();
  await page.goto(`${base}/tests/browser/ui-loading-picker.html`);
  const failures=[];
  for(const [button,label,count] of [['#run','picker',16],['#run-loading','loading',6]]){
   await page.locator(button).click();
   await page.waitForFunction(()=>/^(All |FAIL:)/.test(document.querySelector('#summary').textContent),{},{timeout:45000});
   const result=JSON.parse(await page.locator('#results').innerText());
   assert.equal(result.length,count,`${label}: every case must finish`);
   failures.push(...result.filter(x=>!x.pass));
   console.log(JSON.stringify({width,suite:label,total:result.length,failures:result.filter(x=>!x.pass)}));
  }
  if(red){
   for(const name of ['Escape still closes after scrollbar moved focus to dock','Tab exit still closes after scrollbar moved focus to dock','line-unit wheel moves more than three pixels','page-unit wheel moves one visible list page','slow plan retry restarts waiting with identical props and ignores a double click']){
    assert.ok(failures.some(x=>x.name===name),`RED must catch: ${name}`);
   }
   console.log('EXPECTED_REVIEW_REGRESSIONS_RED');
  }else{
   assert.equal(failures.length,0,'all browser regressions must pass');
   await page.locator('#preview-loading').click();
   for(const label of ['Тёмная','Светлая','Туман']){
    await page.getByRole('button',{name:label,exact:true}).click();
    await page.screenshot({path:`output/ui-loading-picker/loading-${width}-${label}.png`,fullPage:true});
   }
   await page.locator('#manual').click();
   await page.locator('summary').click();
   const list=page.locator('ul[aria-label="Выбрать беседу"]');
   const box=await list.boundingBox();
   if(width===1280){
    const gutter=await list.evaluate(el=>el.offsetWidth-el.clientWidth);
    if(gutter>=10){
     await page.mouse.click(box.x+box.width-gutter/2,box.y+box.height-5);
     assert.equal(await page.locator('details').getAttribute('open'),'','native scrollbar must not collapse');
     await page.keyboard.press('Escape');
     assert.equal(await page.locator('details').getAttribute('open'),null,'Escape after scrollbar must close');
     await page.locator('summary').click();
     console.log('PASS native scrollbar arrow then Escape');
    }else console.log('NOT_RUN native arrow: browser exposes overlay scrollbar without an arrow; focus sequence covered by DOM regression');
    const before=await list.evaluate(el=>el.scrollTop);
    await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
    await page.mouse.wheel(0,300);
    await page.waitForFunction(before=>document.querySelector('ul').scrollTop>before,before);
    assert.equal(await page.locator('#fixture [tabindex="-1"]').nth(1).evaluate(el=>el.scrollTop),0,'native wheel must not move main');
   }
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no horizontal overflow');
   await page.screenshot({path:`output/ui-loading-picker/picker-${width}.png`,fullPage:true});
   console.log(`PASS ${width}px: complete lists, native wheel/scrollbar where present, loading states and themes`);
  }
  await context.close();
 }
 if(!red){
  const context=await browser.newContext({viewport:{width:1280,height:900}});
  await context.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin===new URL(base).origin&&route.request().method()==='GET')return route.continue();if(['fonts.googleapis.com','fonts.gstatic.com'].includes(url.hostname))fontsBlocked++;else blocked++;return route.abort();});
  const page=await context.newPage();await page.goto(`${base}/tests/browser/recovery-regressions.html`);
  await page.locator('#run').click();
  await page.waitForFunction(()=>/^Завершено:/.test(document.querySelector('#summary').textContent),{},{timeout:90000});
  const result=JSON.parse(await page.locator('#results').innerText());
  assert.equal(result.length,25);assert.deepEqual(result.filter(x=>x.status!=='PASS'),[]);
  console.log('PASS recovery25/25: private-content guards, retry, auth races, delay and expiry');
  await context.close();
 }
 assert.equal(blocked,0,'no non-fixture requests allowed');
 console.log(`No external requests, auth writes, messages or payments; ${fontsBlocked} remote font requests blocked`);
}finally{await browser.close();}
