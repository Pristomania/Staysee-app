import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import {createServer} from 'vite';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.STAYSEE_PLAYWRIGHT_MODULE||'playwright');
const server=await createServer({server:{host:'127.0.0.1',port:5227,strictPort:true,watch:null,hmr:false}});
let browser;
try{
 await server.listen();browser=await chromium.launch({headless:true,executablePath:process.env.STAYSEE_BROWSER_PATH});
 await mkdir('output/product-usage-v2',{recursive:true});
 for(const width of [1280,390]){
  const page=await browser.newPage({viewport:{width,height:844}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>route.request().url().startsWith('http://127.0.0.1:5227/')?route.continue():route.abort());
  await page.goto('http://127.0.0.1:5227/tests/browser/product-usage-v2.html');
  await page.getByRole('heading',{name:'Использование приложения'}).waitFor();
  await page.getByText('1,50 мин',{exact:true}).first().waitFor();
  await page.getByRole('tab',{name:'По тарифам',exact:true}).click();
  await page.getByRole('columnheader',{name:'Стэйси тебя знает',exact:true}).waitFor();
  await page.getByRole('cell',{name:'7',exact:true}).first().waitFor();
  const download=page.waitForEvent('download');await page.getByRole('button',{name:'Скачать CSV'}).click();await(await download).saveAs(`output/product-usage-v2/tiers-${width}.csv`);
  await page.getByRole('tab',{name:'Разделы и кнопки'}).click();
  await page.getByRole('textbox',{name:'Поиск действия'}).fill('копирование');
  assert.equal(await page.locator('tbody tr').count(),1);
  await page.getByRole('button',{name:'Обновить',exact:true}).click();
  await page.getByRole('cell',{name:/Чат · Копирование ответа/}).waitFor();
  assert.equal(await page.getByRole('textbox',{name:'Поиск действия'}).inputValue(),'копирование');
  await page.getByRole('combobox',{name:'Действие',exact:true}).selectOption('server.message.saved');
  await page.getByRole('checkbox',{name:'По датам',exact:true}).check();
  await page.getByRole('cell',{name:/^\d{4}-\d{2}-\d{2}/}).waitFor();
  await page.getByRole('combobox',{name:'Устройство',exact:true}).selectOption('phone');
  await page.getByText(/В этом разрезе они не измеряются/).waitFor();
  await page.getByRole('tab',{name:'Качество данных'}).click();
  await page.getByText(/Приватная детализация тем здесь не выдаётся/).waitFor();
  await page.getByRole('button',{name:'off',exact:true}).click();await page.getByText(/Сбор выключен/).waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'page overflow');
  await page.screenshot({path:`output/product-usage-v2/quality-${width}.png`,fullPage:true});
  await page.getByRole('button',{name:'error',exact:true}).click();await page.getByText(/Данные не заменены нулями/).waitFor();
  assert.equal(await page.locator('table').count(),0);assert.deepEqual(errors,[]);
  await page.close();console.log(`PASS v2 ${width}px`);
 }
}finally{await browser?.close();await server.close();}
