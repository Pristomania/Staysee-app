import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
// Owner's wish of 05.12.2026: the open section survives a reload, a swipe back from the payment page and a page the phone dropped; and an empty
// window after coming back is noticed and put right. The pure rules are in src/lib/bootScreen.cases.test.ts and src/lib/resumeGuard.cases.test.ts;
// this checks that the page is wired to them in the right order.
const read=(path:string)=>readFileSync(new URL(`../${path}`,import.meta.url),'utf8');
test('the state of the history entry is read before anything else can write over it',()=>{
 const main=read('src/main.tsx');
 const first=main.search(/^import /m);
 assert.match(main.slice(first),/^import '\.\/lib\/bootScreen\.ts';/,'bootScreen is the very first import');
});
test('a person who is signed in gets the section back instead of the conversations',()=>{
 const app=read('src/App.tsx');
 const branch=app.slice(app.indexOf('AUTH_ENTRY_SCREENS.includes(currentScreen as'));
 const take=branch.indexOf('takeBootScreen()'),toMain=branch.indexOf("replaceNavigation('main')");
 assert.ok(take>0&&toMain>take,'the saved section is taken before the default is chosen');
 assert.match(branch.slice(take,toMain),/applyHistoryState\(back\)[\s\S]*replaceAppHistory\(back\)[\s\S]*return;/,'it is shown, written to the history entry, and the default is skipped');
});
test('the guard against an empty window is started and tells the server what it saw',()=>{
 const main=read('src/main.tsx');
 assert.match(main,/startResumeGuard\(reportPageHealth, reloadPage\)/);
 const reporter=read('src/lib/clientErrorReporter.ts');
 assert.match(reporter,/export function reportPageHealth/);
 assert.match(reporter,/reportHealth = \(message, details\) => reporter\.report\('render_error', message, details\)/);
});
