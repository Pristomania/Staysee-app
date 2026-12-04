/** Reveal a card inside the message viewport without scrolling clipped ancestors. */
export function revealInMessageList(viewport:HTMLElement|null,target:HTMLElement):void{
 if(!viewport)return;
 const top=viewport.scrollTop+target.getBoundingClientRect().top-viewport.getBoundingClientRect().top-viewport.clientTop;
 viewport.scrollTo({top:Math.max(0,top),behavior:'smooth'});
}
