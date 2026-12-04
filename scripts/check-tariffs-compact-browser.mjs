import assert from'node:assert/strict';import{createRequire}from'node:module';import{mkdir}from'node:fs/promises';
const require=createRequire(import.meta.url),{chromium}=require(process.env.STAYSEE_PLAYWRIGHT_MODULE||'playwright');
const base=process.env.STAYSEE_UI_FIXTURE_URL||'http://127.0.0.1:5212';assert.ok(['localhost','127.0.0.1'].includes(new URL(base).hostname));
const browser=await chromium.launch({headless:true,executablePath:process.env.STAYSEE_BROWSER_PATH});
try{
 await mkdir('output/tariffs-footer',{recursive:true});
 for(const width of[320,360,390,1280]){
  const context=await browser.newContext({viewport:{width,height:844},hasTouch:width<500,isMobile:width<500});
  await context.route('**/*',route=>{const r=route.request(),u=new URL(r.url());return u.origin===new URL(base).origin&&r.method()==='GET'?route.continue():route.abort();});
  const page=await context.newPage();await page.goto(base+'/tests/browser/subscription-states.html');
  const summary=page.locator('[data-previous-subscription]');await summary.waitFor();
  for(const theme of['deep','light','mist']){
   await page.getByRole('button',{name:theme,exact:true}).click();await summary.waitFor();
   const actual=await summary.evaluate(el=>{const lines=[...el.querySelectorAll('p')].map(p=>{const box=p.getBoundingClientRect();return{text:p.textContent,top:box.top,bottom:box.bottom,height:box.height,lineHeight:parseFloat(getComputedStyle(p).lineHeight)};});return{lines,overflow:document.documentElement.scrollWidth>innerWidth};});
   assert.deepEqual(actual.lines.map(p=>p.text),['Предыдущий тариф:','Стэйси тебя помнит']);
   assert.ok(actual.lines.every(p=>p.height<=p.lineHeight+1),'each label must occupy exactly one line');assert.ok(actual.lines[1].top>=actual.lines[0].bottom-1);assert.equal(actual.overflow,false);
   assert.equal(await summary.getByRole('button',{name:'Продлить',exact:true}).count(),1);
   await summary.screenshot({path:`output/tariffs-footer/previous-${width}-${theme}.png`});
  }
  console.log(JSON.stringify({width,threeThemesPassed:true}));await context.close();
 }
}finally{await browser.close();}
