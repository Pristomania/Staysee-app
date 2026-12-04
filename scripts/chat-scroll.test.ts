import assert from 'node:assert/strict';
import {test} from 'node:test';
import {revealInMessageList} from '../src/lib/chatScroll';
test('reveals a delayed report by scrolling only the message viewport, never an ancestor',()=>{
 const calls:ScrollToOptions[]=[];
 const viewport={scrollTop:400,clientTop:2,getBoundingClientRect:()=>({top:80}),scrollTo:(options:ScrollToOptions)=>calls.push(options)} as unknown as HTMLElement;
 const report={getBoundingClientRect:()=>({top:1200})} as unknown as HTMLElement;
 revealInMessageList(viewport,report);
 assert.deepEqual(calls,[{top:1518,behavior:'smooth'}]);
 assert.equal(viewport.scrollTop,400,'the browser, not a document scroll or sibling mutation, performs the requested scroll');
});
test('does nothing when the card is outside a message viewport',()=>{
 const report={getBoundingClientRect:()=>{throw Error('must not inspect unrelated content');}} as unknown as HTMLElement;
 revealInMessageList(null,report);
});
