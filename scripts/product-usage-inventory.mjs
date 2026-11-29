// Read-only AST inventory. --patch prints an apply_patch patch; it never writes files.
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const files = [];
function walk(p) {
  for (const d of fs.readdirSync(p, { withFileTypes: true })) {
    const q = path.join(p, d.name);
    if (d.isDirectory() && q.replaceAll('\\', '/') !== 'src/admin') walk(q);
    else if (q.endsWith('.tsx')) files.push(q);
  }
}
walk('src');
const inventory = [];
let patch = '*** Begin Patch\n';
for (const file of files.sort()) {
  const source = fs.readFileSync(file, 'utf8');
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const edits = [], controls = [];
  let index = 0;
  function visit(n) {
    if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
      const tag = n.tagName.getText(sf), attrs = n.attributes.properties;
      const attr = key => attrs.find(a => ts.isJsxAttribute(a) && a.name.getText(sf) === key);
      const lit = key => { const a = attr(key); return a?.initializer && ts.isStringLiteral(a.initializer) ? a.initializer.text : null; };
      const interactive = ['button', 'a', 'select', 'form', 'summary'].includes(tag)
        || (tag === 'input' && ['checkbox', 'radio'].includes(lit('type'))) || lit('role') === 'button';
      if (interactive) {
        index++;
        const id = lit('data-usage-id') || `${path.basename(file, '.tsx')}.${tag}.${index}`;
        let label = lit('aria-label') || lit('title') || '';
        if (!label && ts.isJsxElement(n.parent)) {
          const collect = node => {
            if (ts.isJsxText(node)) label += ` ${node.text}`;
            else if (ts.isJsxElement(node)) for (const child of node.children) collect(child);
          };
          for (const child of n.parent.children) collect(child);
        }
        controls.push({ id, label: label.replace(/\s+/g, ' ').trim().slice(0, 90) || `Действие ${index}`, tag, annotated: !!attr('data-usage-id'),
          line: sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1 });
        if (!attr('data-usage-id') && !file.replaceAll('\\', '/').endsWith('/App.tsx') && !file.endsWith('CodePad.tsx')) edits.push({ at: n.tagName.end, text: ` data-usage-id="${id}"` });
      }
    }
    ts.forEachChild(n, visit);
  }
  visit(sf);
  if (controls.length) inventory.push({ file: file.replaceAll('\\', '/'), controls });
  if (edits.length && process.argv.includes('--patch')) {
    let next = source;
    for (const edit of edits.sort((a, b) => b.at - a.at)) next = next.slice(0, edit.at) + edit.text + next.slice(edit.at);
    const before = source.split(/\r?\n/), after = next.split(/\r?\n/);
    patch += `*** Update File: ${file.replaceAll('\\', '/')}\n`;
    const changed = before.flatMap((line, i) => line === after[i] ? [] : [i]);
    for (let p = 0; p < changed.length; p++) {
      const first = changed[p]; let last = first;
      while (p + 1 < changed.length && changed[p + 1] <= last + 2) last = changed[++p];
      patch += '@@\n';
      for (let i = Math.max(0, first - 1); i <= Math.min(before.length - 1, last + 1); i++) {
        patch += before[i] === after[i] ? ` ${before[i]}\n` : `-${before[i]}\n+${after[i]}\n`;
      }
    }
  }
}
console.log(process.argv.includes('--patch') ? `${patch}*** End Patch` : JSON.stringify(inventory));
