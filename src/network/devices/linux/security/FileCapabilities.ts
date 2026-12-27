import { CAPABILITY_NAMES } from '../pam/PamLinuxHost';

export interface FileCapabilitySet {
  readonly permitted: bigint;
  readonly inheritable: bigint;
  readonly effective: boolean;
}

interface CapabilityState {
  effective: bigint;
  permitted: bigint;
  inheritable: bigint;
}

const LIBCAP_EFF = 1;
const LIBCAP_PER = 2;
const LIBCAP_INH = 4;

export const KERNEL_CAPABILITY_COUNT = CAPABILITY_NAMES.length;
const VFS_CAPABILITY_BITS = 64;

const VFS_CAP_REVISION_2 = 0x02000000;
const VFS_CAP_FLAGS_EFFECTIVE = 1;
const LOW_WORD = 0xffffffffn;

const allBits = (count: number): bigint => (1n << BigInt(count)) - 1n;
const bit = (index: number): bigint => 1n << BigInt(index);

function capabilityName(index: number): string {
  return CAPABILITY_NAMES[index] ?? String(index);
}

function lookupName(text: string, at: number): { index: number; end: number } | null {
  if (/[0-9]/.test(text[at] ?? '')) {
    const match = /^(0x[0-9a-fA-F]+|0[0-7]*|[1-9][0-9]*)/.exec(text.slice(at));
    if (match === null) return null;
    const value = Number(match[1].startsWith('0x') ? parseInt(match[1], 16) : match[1].length > 1 && match[1].startsWith('0') ? parseInt(match[1], 8) : match[1]);
    return value >= VFS_CAPABILITY_BITS ? null : { index: value, end: at + match[1].length };
  }
  for (let index = CAPABILITY_NAMES.length - 1; index >= 0; index--) {
    const name = CAPABILITY_NAMES[index];
    if (text.slice(at, at + name.length).toLowerCase() !== name) continue;
    const next = text[at + name.length] ?? '';
    if (/[A-Za-z0-9_]/.test(next)) continue;
    return { index, end: at + name.length };
  }
  return null;
}

function matchesAll(text: string, at: number): boolean {
  if (text.slice(at, at + 3).toLowerCase() !== 'all') return false;
  return !/[A-Za-z0-9_]/.test(text[at + 3] ?? '');
}

export function capabilitiesFromText(text: string): CapabilityState | null {
  const result: CapabilityState = { effective: 0n, permitted: 0n, inheritable: 0n };
  const everything = allBits(KERNEL_CAPABILITY_COUNT);
  let at = 0;
  const space = (c: string | undefined): boolean => c !== undefined && /\s/.test(c);
  for (;;) {
    while (space(text[at])) at++;
    if (at >= text.length) return result;
    let list = 0n;
    let listed = false;
    if (/[A-Za-z0-9_]/.test(text[at])) {
      for (;;) {
        if (matchesAll(text, at)) {
          at += 3;
          list |= everything;
        } else {
          const found = lookupName(text, at);
          if (found === null) return null;
          list |= bit(found.index);
          at = found.end;
        }
        if (text[at] !== ',') break;
        at++;
        if (!/[A-Za-z0-9_]/.test(text[at] ?? '')) return null;
      }
      listed = true;
    } else if (text[at] === '+' || text[at] === '-') {
      return null;
    } else {
      list = everything;
    }
    let op = text[at++];
    if (op === '=' && (text[at] === '+' || text[at] === '-')) {
      if (!listed) return null;
      op = text[at++] === '+' ? 'P' : 'M';
    } else if (op !== '+' && op !== '-' && op !== '=') {
      return null;
    }
    let flags = 0;
    do {
      const c = text[at];
      if (c !== undefined && !space(c)) {
        at++;
        if (c === 'e') flags |= LIBCAP_EFF;
        else if (c === 'i') flags |= LIBCAP_INH;
        else if (c === 'p') flags |= LIBCAP_PER;
        else return null;
      } else if (op !== '=') {
        return null;
      }
      const apply = (set: boolean): void => {
        if (flags & LIBCAP_EFF) result.effective = set ? result.effective | list : result.effective & ~list;
        if (flags & LIBCAP_PER) result.permitted = set ? result.permitted | list : result.permitted & ~list;
        if (flags & LIBCAP_INH) result.inheritable = set ? result.inheritable | list : result.inheritable & ~list;
      };
      if (op === '=' || op === 'P' || op === 'M') {
        result.effective &= ~list;
        result.permitted &= ~list;
        result.inheritable &= ~list;
        apply(op !== 'M');
        if (op === 'M') apply(false);
      } else {
        apply(op === '+');
      }
      if (text[at] === '+' || text[at] === '-') {
        if (!listed) return null;
        flags = 0;
        op = text[at++];
        if (!/[A-Za-z]/.test(text[at] ?? '')) return null;
      }
    } while (at < text.length && !space(text[at]));
  }
}

function stateFlags(caps: CapabilityState, index: number): number {
  let flags = 0;
  if ((caps.effective & bit(index)) !== 0n) flags |= LIBCAP_EFF;
  if ((caps.permitted & bit(index)) !== 0n) flags |= LIBCAP_PER;
  if ((caps.inheritable & bit(index)) !== 0n) flags |= LIBCAP_INH;
  return flags;
}

const letters = (flags: number): string =>
  `${flags & LIBCAP_EFF ? 'e' : ''}${flags & LIBCAP_INH ? 'i' : ''}${flags & LIBCAP_PER ? 'p' : ''}`;

export function capabilitiesToText(caps: CapabilityState): string {
  const histogram = new Array<number>(8).fill(0);
  for (let n = 0; n < KERNEL_CAPABILITY_COUNT; n++) histogram[stateFlags(caps, n)]++;
  let prevailing = 7;
  for (let t = 7; t-- > 0;) if (histogram[t] >= histogram[prevailing]) prevailing = t;
  let base = `=${letters(prevailing)}`;
  let text = '';
  for (let t = 8; t-- > 0;) {
    if (t === prevailing || histogram[t] === 0) continue;
    const names: string[] = [];
    for (let n = 0; n < KERNEL_CAPABILITY_COUNT; n++) if (stateFlags(caps, n) === t) names.push(capabilityName(n));
    let clause = ` ${names.join(',')}`;
    const raised = t & ~prevailing;
    if (raised !== 0) {
      let op = '+';
      if (base === '=' && text === '') {
        base = '';
        clause = names.join(',');
        op = '=';
      }
      clause += `${op}${letters(raised)}`;
    }
    const lowered = ~t & prevailing;
    if (lowered !== 0) clause += `-${letters(lowered)}`;
    text += clause;
  }
  const extra = new Array<number>(8).fill(0);
  for (let n = KERNEL_CAPABILITY_COUNT; n < VFS_CAPABILITY_BITS; n++) extra[stateFlags(caps, n)]++;
  for (let t = 8; t-- > 1;) {
    if (extra[t] === 0) continue;
    const names: string[] = [];
    for (let n = KERNEL_CAPABILITY_COUNT; n < VFS_CAPABILITY_BITS; n++) if (stateFlags(caps, n) === t) names.push(capabilityName(n));
    text += ` ${names.join(',')}+${letters(t)}`;
  }
  return `${base}${text}`;
}

export function fileCapabilitiesToState(set: FileCapabilitySet): CapabilityState {
  return { permitted: set.permitted, inheritable: set.inheritable, effective: set.effective ? set.permitted | set.inheritable : 0n };
}

export function stateToFileCapabilities(caps: CapabilityState): FileCapabilitySet | 'EINVAL' {
  if ((caps.effective | caps.permitted | caps.inheritable) >> BigInt(VFS_CAPABILITY_BITS) !== 0n) return 'EINVAL';
  const effective = caps.effective !== 0n;
  if (effective && ((~caps.effective) & (caps.permitted | caps.inheritable)) !== 0n) return 'EINVAL';
  return { permitted: caps.permitted, inheritable: caps.inheritable, effective };
}

export function capabilityStatesDiffer(a: CapabilityState, b: CapabilityState): { readonly permitted: boolean; readonly inheritable: boolean; readonly effective: boolean } {
  return { permitted: a.permitted !== b.permitted, inheritable: a.inheritable !== b.inheritable, effective: a.effective !== b.effective };
}

export function capabilityNamed(name: string): number {
  return CAPABILITY_NAMES.indexOf(name);
}

export function permitsCapability(set: FileCapabilitySet, name: string): boolean {
  return (set.permitted >> BigInt(capabilityNamed(name.toLowerCase())) & 1n) === 1n;
}

export function decodeCapabilityAttribute(bytes: Uint8Array): FileCapabilitySet {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const pair = (low: number, high: number): bigint => BigInt(view.getUint32(low, true)) | (BigInt(view.getUint32(high, true)) << 32n);
  return { permitted: pair(4, 12), inheritable: pair(8, 16), effective: (view.getUint32(0, true) & VFS_CAP_FLAGS_EFFECTIVE) !== 0 };
}

export function encodeCapabilityAttribute(set: FileCapabilitySet): Uint8Array {
  const words = [
    VFS_CAP_REVISION_2 | (set.effective ? VFS_CAP_FLAGS_EFFECTIVE : 0),
    Number(set.permitted & LOW_WORD), Number(set.inheritable & LOW_WORD), Number(set.permitted >> 32n), Number(set.inheritable >> 32n),
  ];
  const bytes = new Uint8Array(words.length * 4);
  const view = new DataView(bytes.buffer);
  words.forEach((word, index) => view.setUint32(index * 4, word, true));
  return bytes;
}
