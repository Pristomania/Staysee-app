export const INTERFACE_SIZE_KEY = 'staysee-interface-size';
export const INTERFACE_SIZES = [100, 115, 130] as const;
export type InterfaceSize = typeof INTERFACE_SIZES[number];

export function parseInterfaceSize(value: string | null): InterfaceSize {
  return INTERFACE_SIZES.find(size => String(size) === value) ?? 100;
}

export function stepInterfaceSize(size: InterfaceSize, direction: -1 | 1): InterfaceSize {
  return INTERFACE_SIZES[Math.max(0, Math.min(2, INTERFACE_SIZES.indexOf(size) + direction))];
}

export function readInterfaceSize(): InterfaceSize {
  try { return parseInterfaceSize(localStorage.getItem(INTERFACE_SIZE_KEY)); }
  catch { return 100; }
}
