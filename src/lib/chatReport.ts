const TITLE='Предварительный обзор беседы';
const HEADINGS=['Что повторялось','Что изменилось','Что запомнилось','На что обратить внимание'];
/** Presentation only: never grants features or interprets HTML. */
export function chatReport(sender:string,text:string):{title:string;content:string}|null{
 if(sender!=='ai')return null;
 const lines=text.trim().split(/\r?\n/);
 if(lines.shift()?.trim()!==TITLE)return null;
 const content=lines.join('\n').trim();
 const headings=Array.from(content.matchAll(/^##\s+([^\n]+)$/gm),m=>m[1].trim());
 if(headings.length!==HEADINGS.length||headings.some((h,i)=>h!==HEADINGS[i]))return null;
 return {title:TITLE,content};
}
