// The end of the free messages in the chat (owner's decision of 29.11.2026): with the thirtieth message the send arrow
// closes, the report starts to show, and the way to the tariffs stands above the input.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import ts from 'typescript';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const chat = read('src/components/screens/ChatScreen.tsx');

describe('the end of the free messages in the chat', () => {
  it('knows it from the moment the last free message is sent, and forgets it when that message did not go', () => {
    assert.match(chat, /const freeOver = freeIsOver\(tier, counter, lastFreeSent === currentConversation\?\.id\);/);
    assert.match(chat, /if \(freeOver\) return;/);
    assert.match(chat, /if \(isLastFreeMessage\(tier, counter\)\) setLastFreeSent\(convId\);/);
    const failed = chat.slice(chat.indexOf('const failSend ='), chat.indexOf('const userCapture ='));
    assert.match(failed, /setLastFreeSent\(null\);/);
  });

  it('closes the arrow, also while the last reply is being made, and leads to the tariffs once it has come', () => {
    // The closed arrow stands before the «stop» one: it shows from the moment the last message is sent.
    const sf=ts.createSourceFile('ChatScreen.tsx',chat,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
    let closed;
    function visit(node){if(ts.isJsxOpeningElement(node)&&node.attributes.properties.some(a=>ts.isJsxAttribute(a)&&a.name.getText(sf)==='data-closed-send'))closed=node;ts.forEachChild(node,visit);}
    visit(sf);assert.ok(closed,'closed send is present');
    const attr=name=>closed.attributes.properties.find(a=>ts.isJsxAttribute(a)&&a.name.getText(sf)===name);
    assert.equal(attr('aria-disabled').initializer.text,'true');
    const expression=attr('onClick').initializer.expression.getText(sf), destinations=[], events=[];
    for(const sending of [true,false]){
      const onClick=new Function('sending','navigateTo','trackUsage',`return (${expression});`)(sending,v=>destinations.push(v),e=>events.push(e));
      onClick();
      assert.equal(destinations.length,sending?0:1);
    }
    assert.deepEqual(destinations,['tariffs']);
    assert.deepEqual(events,[{screen:'chat',action:'chat.send.blocked',outcome:'click'}]);
    assert.ok(chat.indexOf('data-closed-send')<chat.indexOf(') : sending && canStop ? ('),'closed arrow precedes stop');
    assert.match(chat, /\) : sending && canStop \? \(\s*<button\s+type="button"\s+onClick=\{handleStop\}/);
    assert.match(chat, /readOnly=\{freeOver\}/);
  });

  it('shows the way to the tariffs above the input and the report with its reply still on the way', () => {
    assert.match(chat, /\{freeOver \? \(\s*<FreeEndPlate busy=\{sending\} onTariffs=\{\(\) => navigateTo\('tariffs'\)\} \/>/);
    assert.match(chat, /!trimmedSearch && freeOver && \(\s*<TrialReportCard[\s\S]{0,200}?replyPending=\{sending\}/);
  });
});
