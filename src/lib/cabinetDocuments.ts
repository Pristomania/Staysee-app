/**
 * Whether the list of documents of the cabinet was open when a document was pressed (owner, 04.12.2026). Reading a document leaves the
 * cabinet and comes back to a new one, which used to close the list: whoever wanted to read the other documents had to open it again.
 * The memory lives for the way there and back only: the cabinet sets it false when it is left for anything but a document.
 */
let openOnReturn = false;

export function documentsOpenOnReturn(): boolean {
  return openOnReturn;
}

export function setDocumentsOpenOnReturn(open: boolean): void {
  openOnReturn = open;
}
