export type AccessReceiptItem = Readonly<{
  name: string;
  amountKopecks: number;
}>;

/**
 * Prepared full-payment scheme for access, not an enabled payment path.
 * The caller must establish the applicable accounting/VAT treatment, record
 * customer acceptance and persist the returned JSON with the server-side order.
 * Never substitute browser prices or rebuild an existing order from a catalog.
 * No authorization, fiscal registration or delivery is performed here.
 */
export function buildAccessReceipt(
  items: readonly AccessReceiptItem[],
  expectedAmountKopecks: number,
): string {
  if (!Array.isArray(items) || items.length < 1 || items.length > 2) {
    throw new Error("invalid_receipt_items");
  }
  // Same conservative monetary ceiling as the existing checkout snapshot.
  const validAmount = (value: number) => Number.isSafeInteger(value) &&
    value > 0 && value <= 1_000_000_000;
  if (!validAmount(expectedAmountKopecks)) {
    throw new Error("invalid_receipt_amount");
  }
  let total = 0;
  const receiptItems = [];
  for (const item of items) {
    if (!item || typeof item.name !== "string") {
      throw new Error("invalid_receipt_name");
    }
    const name: string = item.name;
    if (
      name.length === 0 || name.length > 128 ||
      name.trim() !== name ||
      Array.from(name).some((char) => {
        const code = char.charCodeAt(0);
        return code < 32 || (code >= 127 && code <= 159);
      })
    ) throw new Error("invalid_receipt_name");
    if (!validAmount(item.amountKopecks)) {
      throw new Error("invalid_receipt_amount");
    }
    total += item.amountKopecks;
    receiptItems.push({
      name,
      quantity: 1,
      sum: item.amountKopecks / 100,
      payment_method: "full_payment",
      payment_object: "service",
      tax: "none",
    });
  }
  if (total !== expectedAmountKopecks) {
    throw new Error("receipt_amount_mismatch");
  }
  return JSON.stringify({ sno: "usn_income", items: receiptItems });
}
