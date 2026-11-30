import assert from 'node:assert/strict';
import { test } from 'node:test';
import postcss from 'postcss';
import scalableTypography from './scalable-typography.mjs';

test('pixel typography scales with root size, borders and layout pixels remain intact', async () => {
  const { css } = await postcss([scalableTypography()]).process('.chat{font-size:15px;line-height:24px;border:1px solid;max-height:200px}.label{font-size:clamp(12px,2vw,16px)}', { from: undefined });
  assert.match(css, /font-size:0.9375rem/);
  assert.match(css, /line-height:1.5rem/);
  assert.match(css, /border:1px solid/);
  assert.match(css, /max-height:200px/);
  assert.match(css, /clamp\(0.75rem,2vw,1rem\)/);
});
