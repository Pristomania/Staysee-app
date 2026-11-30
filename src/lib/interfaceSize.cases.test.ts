const assert = { equal(actual: unknown, expected: unknown) { if (actual !== expected) throw new Error(String(actual) + ' !== ' + String(expected)); } };
function test(_name: string, run: () => void) { run(); }
import { parseInterfaceSize, stepInterfaceSize } from './interfaceSize.ts';

test('stored interface size accepts only the three supported levels', () => {
  for (const size of [100, 115, 130]) assert.equal(parseInterfaceSize(String(size)), size);
  for (const value of [null, '', '999', '115px', 'NaN']) assert.equal(parseInterfaceSize(value), 100);
});
test('size buttons stop at each boundary', () => {
  assert.equal(stepInterfaceSize(100, -1), 100);
  assert.equal(stepInterfaceSize(100, 1), 115);
  assert.equal(stepInterfaceSize(115, 1), 130);
  assert.equal(stepInterfaceSize(130, 1), 130);
  assert.equal(stepInterfaceSize(130, -1), 115);
});
