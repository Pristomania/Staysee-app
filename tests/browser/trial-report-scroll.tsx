import {useLayoutEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {TrialReportCard} from '../../src/components/TrialReportCard';
import {ChatReportCard} from '../../src/components/ChatReportCard';
import {ThemeProvider} from '../../src/context/ThemeContext';
import type {MonthSummaryDeps} from '../../src/lib/monthSummaryDeps';
import '../../src/index.css';
const nativeScrollIntoView=HTMLElement.prototype.scrollIntoView;
document.documentElement.dataset.reportAncestorScrollCalls='0';
HTMLElement.prototype.scrollIntoView=function(options){
 if(this.hasAttribute('data-trial-report'))document.documentElement.dataset.reportAncestorScrollCalls=String(Number(document.documentElement.dataset.reportAncestorScrollCalls)+1);
 nativeScrollIntoView.call(this,options);
};
const text=Array.from({length:35},(_,i)=>[`## Вымышленный пункт ${i+1}`,'Обычная ситуация для проверки высоты карточки, без личных данных.'].join(String.fromCharCode(10))).join(String.fromCharCode(10,10));
const deps:MonthSummaryDeps={ask:async()=>({state:'done'}),fetch:async()=>[{id:'test',user_id:'fictional',conversation_id:'fictional',entry_type:'trial',entry_date:'2026-12-04',created_at:'2026-12-04T00:00:00Z',content:text}],remove:async()=>true};
function Fixture(){
 const [show,setShow]=useState(false),[preview,setPreview]=useState(false);
 useLayoutEffect(()=>{document.documentElement.classList.add('chat-viewport');return()=>document.documentElement.classList.remove('chat-viewport');},[]);
 return <div className="chat-screen h-[100dvh] flex flex-col overflow-hidden bg-[#0e1117] text-[#ece9e3]">
  <header data-header className="shrink-0 h-20 p-4">Верхнее меню <button onClick={()=>setShow(true)}>Показать итоги</button><button onClick={()=>setPreview(true)}>Показать обзор</button></header>
  <div data-chat-messages className="flex-1 min-h-0 overflow-y-auto overscroll-contain"><div className="p-4"><div style={{height:1600}}>Вымышленная история</div>{show&&<TrialReportCard userId="fictional" conversationId="fictional" deps={deps} onConnect={()=>{}}/>}{preview&&<ChatReportCard title="Предварительный обзор беседы" content={text}/>}</div></div>
  <footer data-composer className="shrink-0 h-36 p-4">Поле ввода</footer>
 </div>;
}
createRoot(document.getElementById('root')!).render(<ThemeProvider><Fixture/></ThemeProvider>);
