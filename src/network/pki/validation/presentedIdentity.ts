import { bytesToHex, bytesToUtf8 } from '@/crypto/encoding';
import { TAG, type DerNode } from '../der/Asn1';
import { addressBytes } from '../der/X509Der';
import type { CertificateFacts } from './CertificateFacts';
import { nameAttributes, otherName, SMTP_UTF8_MAILBOX } from './nameConstraints';

const lower = (text: string): string => text.replace(/[A-Z]/g, (letter) => letter.toLowerCase());
const LABEL = /^(?!-)[A-Za-z0-9-]*[A-Za-z0-9]$/;

function wildcardPosition(pattern: string): number {
  const [first, ...rest] = pattern.split('.');
  const star = first.indexOf('*');
  if (star < 0 || star !== first.lastIndexOf('*') || rest.length < 2 || !rest.every((label) => LABEL.test(label))) return -1;
  if (star !== 0 && star !== first.length - 1) return -1;
  const literal = first.replace('*', '');
  if (star > 0 && lower(literal).startsWith('xn--')) return -1;
  return literal === '' || /^[A-Za-z0-9-]+$/.test(literal) && !(star === 0 ? /-$/ : /^-/).test(literal) ? star : -1;
}

function sameHost(pattern: string, reference: string): boolean {
  const compared = reference.startsWith('.') && reference.length > 1 && pattern.length > reference.length ? pattern.slice(-reference.length) : pattern;
  return !compared.includes('\0') && lower(compared) === lower(reference);
}

function hostMatches(pattern: string, reference: string): boolean {
  const star = reference.length > 1 && reference.startsWith('.') ? -1 : wildcardPosition(pattern);
  if (star < 0) return sameHost(pattern, reference);
  const [prefix, suffix] = [pattern.slice(0, star), pattern.slice(star + 1)];
  if (reference.length < prefix.length + suffix.length) return false;
  if (lower(reference.slice(0, prefix.length)) !== lower(prefix) || lower(reference.slice(reference.length - suffix.length)) !== lower(suffix)) return false;
  const covered = reference.slice(prefix.length, reference.length - suffix.length);
  const wholeLabel = prefix === '' && suffix.startsWith('.');
  if (wholeLabel && covered === '') return false;
  if (!wholeLabel && lower(reference).startsWith('xn--')) return false;
  return covered === '*' || /^[A-Za-z0-9-]*$/.test(covered);
}

function mailboxMatches(presented: string, reference: string): boolean {
  const at = presented.lastIndexOf('@');
  return at < 0 ? presented === reference : presented.slice(0, at) === reference.slice(0, at) && lower(presented.slice(at)) === lower(reference.slice(at));
}

function identityMatches(
  facts: CertificateFacts, kind: number, attribute: string, matches: (presented: string) => boolean,
): string | null {
  let presented = false;
  for (const name of facts.alternativeNames ?? []) {
    const number = name.tag & 0x1f;
    if (number === 0 && kind === 1) {
      const { type, value } = otherName(name);
      if (type !== SMTP_UTF8_MAILBOX) continue;
      presented = true;
      if (value.tag === TAG.UTF8_STRING && matches(bytesToUtf8(value.content))) return bytesToUtf8(value.content);
    } else if (number === kind) {
      presented = true;
      const text = String.fromCharCode(...name.content);
      if (text.length > 0 && matches(text)) return text;
    } else if (number === 0) presented = true;
  }
  if (presented) return null;
  const named = nameAttributes(facts.subjectNode, attribute).map((value: DerNode) => bytesToUtf8(value.content));
  return named.find((text) => text.length > 0 && matches(text)) ?? null;
}

export function presentedHost(facts: CertificateFacts, host: string): string | null {
  return identityMatches(facts, 2, '2.5.4.3', (presented) => hostMatches(presented, host));
}

export function presentsMailbox(facts: CertificateFacts, address: string): boolean {
  return null !== identityMatches(facts, 1, '1.2.840.113549.1.9.1', (presented) => mailboxMatches(presented, address));
}

export function presentsAddress(facts: CertificateFacts, address: string): boolean {
  const wanted = addressBytes(address);
  return wanted !== null && (facts.alternativeNames ?? []).some((name) => (name.tag & 0x1f) === 7 && bytesToHex(name.content) === bytesToHex(wanted));
}
