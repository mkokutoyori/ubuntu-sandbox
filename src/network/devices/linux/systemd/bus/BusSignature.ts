const BASIC_TYPES = 'ybnqiuxtdsogh';
const CLOSING: Readonly<Record<string, string>> = { '(': ')', '{': '}' };

export function elementLength(signature: string, at = 0): number | null {
  const type = signature[at];
  if (type === undefined) return null;
  if (BASIC_TYPES.includes(type) || type === 'v') return 1;
  if (type === 'a') {
    const element = elementLength(signature, at + 1);
    return element === null ? null : element + 1;
  }
  const closing = CLOSING[type];
  if (closing === undefined) return null;
  let length = 1;
  while (signature[at + length] !== closing) {
    const inner = elementLength(signature, at + length);
    if (inner === null) return null;
    length += inner;
  }
  return length === 1 ? null : length + 1;
}

export function elementsOf(signature: string): string[] {
  const elements: string[] = [];
  for (let at = 0; at < signature.length;) {
    const length = elementLength(signature, at);
    if (length === null) return elements;
    elements.push(signature.slice(at, at + length));
    at += length;
  }
  return elements;
}

export const isStructure = (type: string): boolean => type.startsWith('(') || type.startsWith('{');
export const membersOf = (type: string): string[] => elementsOf(type.slice(1, -1));
