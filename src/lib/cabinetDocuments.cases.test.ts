/**
 * Run: npx tsx src/lib/cabinetDocuments.cases.test.ts
 * The cabinet remembers for one return that the list of documents was open when a document was pressed (owner, 04.12.2026).
 */
import { documentsOpenOnReturn, setDocumentsOpenOnReturn } from './cabinetDocuments.ts';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

assert(documentsOpenOnReturn() === false, 'at the start the list is closed');
setDocumentsOpenOnReturn(true);
assert(documentsOpenOnReturn() === true, 'after a document is pressed it is remembered as open');
assert(documentsOpenOnReturn() === true, 'reading it does not spend it (a screen may read twice while it is being built)');
setDocumentsOpenOnReturn(false);
assert(documentsOpenOnReturn() === false, 'leaving for anything else forgets it');

console.log('cabinetDocuments.cases.test.ts — all passed');
