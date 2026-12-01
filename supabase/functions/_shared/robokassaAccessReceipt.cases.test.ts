import assert from "node:assert/strict";
import { test } from "node:test";
import { buildAccessReceipt } from "./robokassaAccessReceipt.ts";

test("one payment buys access, not individual messages", () => {
  assert.deepEqual(JSON.parse(buildAccessReceipt([
    { name: "StaySee AI, доступ: 100 дополнительных сообщений", amountKopecks: 99000 },
  ], 99000)), {
    sno: "usn_income",
    items: [{
      name: "StaySee AI, доступ: 100 дополнительных сообщений",
      quantity: 1,
      sum: 990,
      payment_method: "full_payment",
      payment_object: "service",
      tax: "none",
    }],
  });
});

test("subscription plus minutes retains two separately priced access items", () => {
  const items = Object.freeze([
    Object.freeze({ name: "StaySee AI «Стэйси тебя помнит», доступ на 30 дней", amountKopecks: 249000 }),
    Object.freeze({ name: "StaySee AI, доступ: 60 дополнительных минут голоса", amountKopecks: 39000 }),
  ]);
  const receipt = JSON.parse(buildAccessReceipt(items, 288000));
  assert.deepEqual(receipt.items.map((item: { sum: number; quantity: number; payment_method: string }) =>
    [item.sum, item.quantity, item.payment_method]), [[2490, 1, "full_payment"], [390, 1, "full_payment"]]);
  assert.equal(items[0].amountKopecks, 249000);
});

test("saved prices and names are not replaced with the current catalog", () => {
  const receipt = JSON.parse(buildAccessReceipt([
    { name: "Доступ, ранее согласованная цена", amountKopecks: 199001 },
  ], 199001));
  assert.equal(receipt.items[0].name, "Доступ, ранее согласованная цена");
  assert.equal(receipt.items[0].sum, 1990.01);
});

test("rejects an invoice amount differing even by one kopeck", () => {
  assert.throws(() => buildAccessReceipt([{ name: "Доступ", amountKopecks: 99000 }], 99001), /receipt_amount_mismatch/);
});

test("rejects noninteger, nonpositive and unsafe monetary values", () => {
  for (const bad of [0, -1, 0.1, NaN, Infinity, Number.MAX_SAFE_INTEGER, "99000", null]) {
    assert.throws(() => buildAccessReceipt([
      { name: "Доступ", amountKopecks: bad as number },
    ], 99000), /invalid_receipt_amount/);
    assert.throws(() => buildAccessReceipt([
      { name: "Доступ", amountKopecks: 99000 },
    ], bad as number), /invalid_receipt_amount/);
  }
});

test("rejects empty or too large baskets", () => {
  for (const items of [[], Array(3).fill({ name: "Доступ", amountKopecks: 1 }), null, {}]) {
    assert.throws(() => buildAccessReceipt(items as never, 3), /invalid_receipt_items/);
  }
});

test("validates each name without silently modifying the saved snapshot", () => {
  for (const name of ["", " ", " Доступ", "Доступ ", "Доступ\n", "Дос\u0000туп", "Доступ\u007f", "я".repeat(129), null, 123]) {
    assert.throws(() => buildAccessReceipt([
      { name: name as string, amountKopecks: 1 },
    ], 1), /invalid_receipt_name/);
  }
  const receipt = JSON.parse(buildAccessReceipt([
    { name: '"Доступ" \\ ' + "я".repeat(116), amountKopecks: 1 },
  ], 1));
  assert.equal(receipt.items[0].sum, 0.01);
  assert.match(receipt.items[0].name, /^"Доступ" \\/);
});

test("rejects C1 control characters inside a saved receipt name", () => {
  for (const control of [0x80, 0x85, 0x9f]) {
    assert.throws(() => buildAccessReceipt([
      { name: `Дос${String.fromCharCode(control)}туп`, amountKopecks: 99000 },
    ], 99000), /invalid_receipt_name/);
  }
});
