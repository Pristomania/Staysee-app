/* eslint-disable react-refresh/only-export-components -- Standalone browser fixture entrypoint, not an imported component module. */
import React,{useState} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {ThemeProvider,useTheme} from '../../src/context/ThemeContext';
import {ConversationScopePicker} from '../../src/components/ConversationScopePicker';
import {StickyScreenLayout} from '../../src/components/layout/StickyScreenLayout';
import {LoadingNotice} from '../../src/components/LoadingNotice';
import {PlanVerificationNotice} from '../../src/components/PlanVerificationNotice';
import '../../src/index.css';

// Real components and DOM; only conversation metadata is synthetic. No API/auth.
const fixture=document.querySelector('#fixture')!;
const output=document.querySelector('#results')!;
const summary=document.querySelector('#summary')!;
const options=Array.from({length:100},(_,i)=>({id:`fictional-${i}`,title:`Тестовая беседа ${i+1}`}));
let root:Root|null=null;
const check=(condition:unknown,message:string)=>{if(!condition)throw Error(message);};
const frame=()=>new Promise<void>(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())));
async function until(predicate:()=>unknown,message:string,timeout=3000){const limit=performance.now()+timeout;while(!predicate()){if(performance.now()>limit)throw Error(message);await frame();}}
function Sample({count=100}:{count?:number}){
 const {theme}=useTheme();
 const [id,setId]=useState('fictional-0');
 return <StickyScreenLayout header={<div className={theme.textPrimary}><button id="outside" type="button">Вне списка</button><output id="selected">{id}</output></div>} dock={<ConversationScopePicker plain options={options.slice(0,count)} selectedId={id} onSelect={setId}/>}>
  <div className={theme.textPrimary}><textarea aria-label="Текст для проверки прокрутки" rows={2} defaultValue={Array(50).fill('Тестовая строка').join('\n')}/>{Array.from({length:40},(_,i)=><p key={i} style={{padding:20}}>Вымышленное содержимое {i+1}</p>)}</div>
 </StickyScreenLayout>;
}
async function mount(count=100){root?.unmount();root=createRoot(fixture);root.render(<ThemeProvider><Sample count={count}/></ThemeProvider>);await until(()=>fixture.querySelector('#selected'),'fixture did not mount');await frame();}
const menu=()=>fixture.querySelector('details')!;
const list=()=>menu().querySelector('ul')!;
const toggle=()=>menu().querySelector('summary')!;
const main=()=>fixture.querySelectorAll<HTMLDivElement>('[tabindex="-1"]')[1];
const pointer=(el:Element)=>el.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'mouse'}));
const wheel=(el:Element,deltaY:number,deltaMode=0)=>{const event=new WheelEvent('wheel',{bubbles:true,cancelable:true,deltaY,deltaMode});el.dispatchEvent(event);return event;};
async function open(){toggle().focus();toggle().click();await frame();check(menu().open,'menu did not open');}

const tests:[string,()=>Promise<void>][]=[
 ['native scrollbar-like focus does not close the list',async()=>{await mount();await open();pointer(list());list().closest<HTMLDivElement>('[tabindex="-1"]')!.focus();await frame();check(menu().open,'scrollbar focus collapsed the menu');}],
 ['Escape still closes after scrollbar moved focus to dock',async()=>{await mount();await open();const dock=list().closest<HTMLDivElement>('[tabindex="-1"]')!;pointer(list());dock.focus();dock.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));check(!menu().open,'Escape after scrollbar left menu open');check(document.activeElement===toggle(),'Escape after scrollbar lost trigger focus');}],
 ['Tab exit still closes after scrollbar moved focus to dock',async()=>{await mount();await open();const dock=list().closest<HTMLDivElement>('[tabindex="-1"]')!;pointer(list());dock.focus();dock.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true}));fixture.querySelector<HTMLButtonElement>('#outside')!.focus();await frame();check(!menu().open,'Tab exit after scrollbar left menu open');}],
 ['Tab from dock into the list keeps it open',async()=>{await mount();await open();const dock=list().closest<HTMLDivElement>('[tabindex="-1"]')!;pointer(list());dock.focus();dock.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true}));list().querySelector('button')!.focus();await frame();check(menu().open,'Tab into list collapsed it');}],
 ['wheel scrolls the nested list rather than the screen',async()=>{await mount();await open();wheel(list(),100);check(list().scrollTop===100,'wheel did not scroll list');check(main().scrollTop===0,'wheel scrolled background');}],
 ['line-unit wheel moves more than three pixels',async()=>{await mount();await open();wheel(list(),3,1);check(list().scrollTop>=30,'line wheel interpreted as pixels');check(main().scrollTop===0,'line wheel moved background');}],
 ['page-unit wheel moves one visible list page',async()=>{await mount();await open();wheel(list(),1,2);check(list().scrollTop===list().clientHeight,'page wheel interpreted as pixels');check(main().scrollTop===0,'page wheel moved background');}],
 ['wheel at the bottom does not move background',async()=>{await mount();await open();list().scrollTop=list().scrollHeight;const bottom=list().scrollTop;wheel(list(),100);check(list().scrollTop===bottom,'list escaped bottom');check(main().scrollTop===0,'bottom wheel jumped background');}],
 ['wheel at the top does not move background',async()=>{await mount();await open();main().scrollTop=100;wheel(list(),-100);check(list().scrollTop===0,'list escaped top');check(main().scrollTop===100,'top wheel jumped background');}],
 ['outside pointer closes without requiring focus movement',async()=>{await mount();await open();pointer(fixture.querySelector('#outside')!);await frame();check(!menu().open,'outside pointer left menu open');}],
 ['Escape closes and returns focus to the summary',async()=>{await mount();await open();const item=list().querySelector('button')!;item.focus();item.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));check(!menu().open,'Escape did not close');check(document.activeElement===toggle(),'Escape lost trigger focus');}],
 ['Tab exit closes but focus on an item does not',async()=>{await mount();await open();const item=list().querySelector('button')!;item.focus();check(menu().open,'focus on item closed');item.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true}));fixture.querySelector<HTMLButtonElement>('#outside')!.focus();await frame();check(!menu().open,'Tab exit left menu open');}],
 ['last of 100 choices can be selected and reopened',async()=>{await mount();await open();list().scrollTop=list().scrollHeight;list().querySelectorAll('button')[99].click();await frame();check(fixture.querySelector('#selected')?.textContent==='fictional-99','last choice not selected');check(!menu().open,'selection did not close');await open();check(list().querySelector('[aria-pressed="true"]')?.textContent==='Тестовая беседа 100','selected choice not retained');}],
 ['wheel over text input stays native',async()=>{await mount();const event=wheel(fixture.querySelector('textarea')!,100);check(!event.defaultPrevented,'layout intercepted textarea wheel');check(main().scrollTop===0,'textarea moved background');}],
 ['wheel over main content still scrolls the screen',async()=>{await mount();wheel(main().querySelector('p')!,100);check(main().scrollTop===100,'screen wheel stopped working');}],
 ['empty and one-item lists remain usable',async()=>{await mount(0);check(!fixture.querySelector('details'),'empty picker exposed choices');await mount(1);await open();check(list().querySelectorAll('button').length===1,'one choice missing');list().querySelector('button')!.click();await frame();check(!menu().open,'one-item selection left menu open');}],
];
function LoadingPreview({initialError=false,busy=false}:{initialError?:boolean;busy?:boolean}){
 const {theme,setTheme}=useTheme();
 const [failed,setFailed]=useState(initialError);
 const [attempts,setAttempts]=useState(0);
 return <div data-loading-preview data-ui-theme={theme.name} className={`${theme.bg} ${theme.textPrimary}`}>
  <nav className="flex flex-wrap gap-4 p-4" aria-label="Тема тестового экрана">
   <button onClick={()=>setTheme('deep')}>Тёмная</button><button onClick={()=>setTheme('light')}>Светлая</button><button onClick={()=>setTheme('mist')}>Туман</button><button onClick={()=>setFailed(true)}>Показать ошибку</button><output id="attempts">{attempts}</output>
  </nav>
  <LoadingNotice fullscreen failed={failed} busy={busy} onRetry={()=>{setAttempts(x=>x+1);setFailed(false);}}/>
 </div>;
}
async function mountLoading(props={}){root?.unmount();root=createRoot(fixture);root.render(<ThemeProvider><LoadingPreview {...props}/></ThemeProvider>);await until(()=>fixture.querySelector('[data-loading-preview]'),'loading fixture did not mount');await frame();}
const retry=()=>[...fixture.querySelectorAll('button')].find(x=>x.textContent==='Попробовать снова');
const loadingTests:[string,()=>Promise<void>][]=[
 ['ordinary loading has no retry, error or payment explanation',async()=>{await mountLoading();check(fixture.textContent?.includes('Загружаем…'),'missing loading label');check(!retry(),'premature retry');check(!/Проверяем|оплат|тариф/i.test(fixture.textContent||''),'technical copy leaked');}],
 ['all three themes use their own background',async()=>{await mountLoading();for(const [label,want] of [['Тёмная','rgb(14, 17, 23)'],['Светлая','rgb(247, 244, 239)'],['Туман','rgb(26, 30, 36)']]){[...fixture.querySelectorAll('button')].find(x=>x.textContent===label)!.click();await frame();const container=fixture.querySelector('[role="status"]')!.parentElement!;check(getComputedStyle(container).backgroundColor===want,`wrong background for ${label}`);}}],
 ['failed loading retries once and returns to quiet waiting',async()=>{await mountLoading({initialError:true});check(fixture.textContent?.includes('Не удалось загрузить'),'failure missing');check(retry(),'failure retry missing');retry()!.click();await frame();check(fixture.querySelector('#attempts')?.textContent==='1','retry callback not called once');check(!retry(),'old failure retry remained');check(fixture.textContent?.includes('Загружаем…'),'retry not loading');}],
 ['a running retry cannot be clicked again',async()=>{await mountLoading({initialError:true,busy:true});check(retry()?.disabled,'busy retry is enabled');}],
 ['slow loading offers recovery only after eight seconds',async()=>{await mountLoading();check(!retry(),'slow recovery shown immediately');await until(()=>retry(),'slow recovery never appeared',10000);check(fixture.textContent?.includes('Загрузка занимает больше времени'),'slow explanation missing');}],
 ['slow plan retry restarts waiting with identical props and ignores a double click',async()=>{let attempts=0;root?.unmount();root=createRoot(fixture);root.render(<ThemeProvider><PlanVerificationNotice failed={false} onRetry={()=>{attempts++;}}/></ThemeProvider>);await until(()=>retry(),'initial slow retry missing',10000);const button=retry()!;button.click();button.click();await frame();check(attempts===1,'one retry started multiple reads');check(!retry(),'slow retry did not return to quiet waiting');check(!fixture.textContent?.includes('больше времени'),'stale slow warning remained');await until(()=>retry(),'new attempt never offered recovery',10000);check(attempts===1,'recovery display retried by itself');}],
];
document.querySelector<HTMLButtonElement>('#manual')!.onclick=()=>void mount();
async function run(selected:typeof tests,label:string){
 summary.textContent='Проверка…';output.textContent='';const results=[];
 for(const [name,run] of selected){try{await run();results.push({name,pass:true});}catch(error){results.push({name,pass:false,error:String(error)});}output.textContent=JSON.stringify(results,null,2);}
 summary.textContent=results.every(x=>x.pass)?`All ${results.length} ${label} browser regressions PASS`:`FAIL: ${results.filter(x=>!x.pass).length}/${results.length}`;
}
document.querySelector<HTMLButtonElement>('#run')!.onclick=()=>void run(tests,'picker');
document.querySelector<HTMLButtonElement>('#run-loading')!.onclick=()=>void run(loadingTests,'loading');
document.querySelector<HTMLButtonElement>('#preview-loading')!.onclick=()=>void mountLoading();
void mount();
