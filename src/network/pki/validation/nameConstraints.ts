import { bytesToUtf8, utf8ToBytes } from '@/crypto/encoding';
import { unicodeHostName } from '@/network/dns/punycode';
import { children, contextTag, der, oidValue, parseDer, TAG, type DerNode } from '../der/Asn1';
import { canonicalName, type CertificateFacts } from './CertificateFacts';
import { VERIFY_ERROR, type VerifyErrorCode } from './verificationErrors';

const OTHER_NAME = 0;
const EMAIL = 1;
const DNS = 2;
const DIRECTORY = 4;
const LOCATION = 6;
const ADDRESS = 7;

export const SMTP_UTF8_MAILBOX = '1.3.6.1.5.5.7.8.9';
const COMMON_NAME = '2.5.4.3';
const EMAIL_ADDRESS = '1.2.840.113549.1.9.1';
const MAXIMUM_CHECKS = 1 << 20;

const { PERMITTED_VIOLATION, UNSUPPORTED_NAME_SYNTAX } = VERIFY_ERROR;

type NameVerdict = VerifyErrorCode | null;

interface ConstrainedName { readonly kind: number; readonly node: DerNode }

const kindOf = (node: DerNode): number => node.tag & 0x1f;
const textOf = (node: DerNode): string => String.fromCharCode(...node.content);
const lower = (text: string): string => text.replace(/[A-Z]/g, (letter) => letter.toLowerCase());
const sameText = (left: string, right: string): boolean => lower(left) === lower(right);

export function otherName(node: DerNode): { readonly type: string; readonly value: DerNode } {
  const [type, wrapper] = children(node);
  return { type: oidValue(type), value: children(wrapper)[0] };
}

export function nameAttributes(name: DerNode, oid: string): DerNode[] {
  return children(name).flatMap((set) => children(set).map((pair) => children(pair)).filter(([type]) => oidValue(type) === oid).map(([, value]) => value));
}

export const nameEntryCount = (name: DerNode): number => children(name).reduce((count, set) => count + children(set).length, 0);

function dnsVerdict(name: string, base: string): NameVerdict {
  if (base === '') return null;
  if (name.length < base.length) return PERMITTED_VIOLATION;
  if (name.length > base.length && !base.startsWith('.') && name[name.length - base.length - 1] !== '.') return PERMITTED_VIOLATION;
  return sameText(name.slice(name.length - base.length), base) ? null : PERMITTED_VIOLATION;
}

const endsUnder = (name: string, base: string): boolean => name.length > base.length && sameText(name.slice(-base.length), base);

function emailVerdict(address: string, base: string): NameVerdict {
  const at = address.lastIndexOf('@');
  const baseAt = base.lastIndexOf('@');
  if (at < 0) return UNSUPPORTED_NAME_SYNTAX;
  if (baseAt < 0 && base.startsWith('.')) return endsUnder(address, base) ? null : PERMITTED_VIOLATION;
  if (baseAt > 0 && base.slice(0, baseAt) !== address.slice(0, at)) return PERMITTED_VIOLATION;
  return sameText(address.slice(at + 1), base.slice(baseAt + 1)) ? null : PERMITTED_VIOLATION;
}

function internationalEmailVerdict(mailbox: DerNode, base: string): NameVerdict {
  if (base.includes('\0') || mailbox.tag !== TAG.UTF8_STRING) return UNSUPPORTED_NAME_SYNTAX;
  const address = bytesToUtf8(mailbox.content);
  const at = address.lastIndexOf('@');
  if (at < 0) return UNSUPPORTED_NAME_SYNTAX;
  const host = unicodeHostName(base);
  if (host === null) return VERIFY_ERROR.UNSPECIFIED;
  if (host.startsWith('.')) return endsUnder(address, host) ? null : PERMITTED_VIOLATION;
  return sameText(address.slice(at + 1), host) ? null : PERMITTED_VIOLATION;
}

function locationVerdict(location: string, base: string): NameVerdict {
  const colon = location.indexOf(':');
  if (colon < 0 || location.length - colon < 3 || location.slice(colon + 1, colon + 3) !== '//') return UNSUPPORTED_NAME_SYNTAX;
  const rest = location.slice(colon + 3);
  const port = rest.indexOf(':');
  const end = port >= 0 ? port : rest.indexOf('/');
  const host = end < 0 ? rest : rest.slice(0, end);
  if (host === '') return UNSUPPORTED_NAME_SYNTAX;
  if (base.startsWith('.')) return endsUnder(host, base) ? null : PERMITTED_VIOLATION;
  return sameText(host, base) ? null : PERMITTED_VIOLATION;
}

function addressVerdict(address: Uint8Array, base: Uint8Array): NameVerdict {
  if (![4, 16].includes(address.length) || ![8, 32].includes(base.length)) return UNSUPPORTED_NAME_SYNTAX;
  if (address.length * 2 !== base.length) return PERMITTED_VIOLATION;
  const outside = address.some((octet, index) => (octet & base[address.length + index]) !== (base[index] & base[address.length + index]));
  return outside ? PERMITTED_VIOLATION : null;
}

function directoryVerdict(name: DerNode, base: DerNode): NameVerdict {
  return canonicalName(name).startsWith(canonicalName(base)) ? null : PERMITTED_VIOLATION;
}

function singleVerdict({ kind, node }: ConstrainedName, base: DerNode): NameVerdict {
  switch (kind) {
    case OTHER_NAME: {
      const { type, value } = otherName(node);
      return type === SMTP_UTF8_MAILBOX ? internationalEmailVerdict(value, textOf(base)) : VERIFY_ERROR.UNSUPPORTED_CONSTRAINT_TYPE;
    }
    case DIRECTORY: return directoryVerdict(node, children(base)[0]);
    case DNS: return dnsVerdict(textOf(node), textOf(base));
    case EMAIL: return emailVerdict(textOf(node), textOf(base));
    case LOCATION: return locationVerdict(textOf(node), textOf(base));
    case ADDRESS: return addressVerdict(node.content, base.content);
    default: return VERIFY_ERROR.UNSUPPORTED_CONSTRAINT_TYPE;
  }
}

function subtrees(constraints: DerNode, number: number): DerNode[][] {
  const list = children(constraints).find((node) => kindOf(node) === number);
  return list === undefined ? [] : children(list).map(children);
}

const boundsSupported = (bounds: readonly DerNode[]): boolean =>
  bounds.every((bound) => bound.tag === contextTag(0, false) && bound.content.every((byte) => byte === 0));

function nameVerdict(name: ConstrainedName, constraints: DerNode): NameVerdict {
  const kind = name.kind === OTHER_NAME && otherName(name.node).type === SMTP_UTF8_MAILBOX ? EMAIL : name.kind;
  let permitted: boolean | null = null;
  for (const [base, ...bounds] of subtrees(constraints, 0)) {
    if (kindOf(base) !== kind) continue;
    if (!boundsSupported(bounds)) return VERIFY_ERROR.SUBTREE_MINMAX;
    if (permitted === true) continue;
    const verdict = singleVerdict(name, base);
    if (verdict !== null && verdict !== PERMITTED_VIOLATION) return verdict;
    permitted = verdict === null;
  }
  if (permitted === false) return PERMITTED_VIOLATION;
  for (const [base, ...bounds] of subtrees(constraints, 1)) {
    if (kindOf(base) !== kind) continue;
    if (!boundsSupported(bounds)) return VERIFY_ERROR.SUBTREE_MINMAX;
    const verdict = singleVerdict(name, base);
    if (verdict === null) return VERIFY_ERROR.EXCLUDED_VIOLATION;
    if (verdict !== PERMITTED_VIOLATION) return verdict;
  }
  return null;
}

function firstVerdict(names: Iterable<ConstrainedName>, constraints: DerNode): NameVerdict {
  for (const name of names) {
    const verdict = nameVerdict(name, constraints);
    if (verdict !== null) return verdict;
  }
  return null;
}

export function constrainedNamesVerdict(facts: CertificateFacts, constraints: DerNode): NameVerdict {
  const entries = nameEntryCount(facts.subjectNode);
  const alternatives = facts.alternativeNames ?? [];
  const count = entries + alternatives.length;
  const bases = subtrees(constraints, 0).length + subtrees(constraints, 1).length;
  if (count > 0 && bases > MAXIMUM_CHECKS / count) return VERIFY_ERROR.UNSPECIFIED;
  if (entries > 0) {
    const directory = nameVerdict({ kind: DIRECTORY, node: facts.subjectNode }, constraints);
    if (directory !== null) return directory;
    for (const address of nameAttributes(facts.subjectNode, EMAIL_ADDRESS)) {
      if (address.tag !== TAG.IA5_STRING) return UNSUPPORTED_NAME_SYNTAX;
      const verdict = nameVerdict({ kind: EMAIL, node: address }, constraints);
      if (verdict !== null) return verdict;
    }
  }
  return firstVerdict(alternatives.map((node) => ({ kind: kindOf(node), node: kindOf(node) === DIRECTORY ? children(node)[0] : node })), constraints);
}

function hostNameOf(commonName: string): string | null {
  const trimmed = commonName.replace(/\0+$/, '');
  return /^[A-Za-z0-9_](?:[A-Za-z0-9_-]|\.(?![.-]))*$/.test(trimmed) && !/[-.]$|-\./.test(trimmed) && trimmed.includes('.') ? trimmed : null;
}

export function commonNamesVerdict(facts: CertificateFacts, constraints: DerNode): NameVerdict {
  for (const value of nameAttributes(facts.subjectNode, COMMON_NAME)) {
    const text = bytesToUtf8(value.content);
    if (text.replace(/\0+$/, '').includes('\0')) return UNSUPPORTED_NAME_SYNTAX;
    const host = hostNameOf(text);
    if (host === null) continue;
    const node = parseDer(der.implicit(DNS, utf8ToBytes(host)));
    const verdict = nameVerdict({ kind: DNS, node }, constraints);
    if (verdict !== null) return verdict;
  }
  return null;
}

export const hasDnsName = (facts: CertificateFacts): boolean => (facts.alternativeNames ?? []).some((name) => kindOf(name) === DNS);
