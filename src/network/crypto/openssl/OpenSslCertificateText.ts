import { bytesToHex } from '@/crypto/encoding';
import { md5, sha1 } from '@/crypto/hash';
import { trustOf } from '@/network/pki/CertificateTrust';
import { parseDer, type DerNode } from '@/network/pki/der/Asn1';
import { canonicalNameBytes } from '@/network/pki/der/DistinguishedName';
import { ONE_LINE_NAME, printedName } from '@/network/pki/der/NamePrinting';
import { objectLongName, objectShortName } from '@/network/pki/der/objectIdentifiers';
import {
  certificateExtensionNodes, certificateVersion, issuerNameDerOf, subjectNameDerOf, type ExtensionNode,
} from '@/network/pki/der/X509Der';
import { type X509Certificate } from '@/network/pki/X509Certificate';
import { extensionTextLines, type UnknownExtensionStyle } from './ExtensionText';
import { factsOf } from '@/network/pki/validation/CertificateFacts';
import { purposeGrade, PURPOSES, type PurposeName } from '@/network/pki/validation/purposes';
import { embeddedAlgorithmLines, opensslDate, signatureTextLines } from './OpenSslText';
import { publicKeyTextLines } from './KeyText';

const TEXT_PARTS = [
  'header', 'version', 'serial', 'signame', 'validity', 'subject', 'issuer', 'pubkey', 'extensions', 'sigdump', 'aux', 'attributes',
] as const;

export type TextPart = (typeof TEXT_PARTS)[number];

export interface TextView {
  readonly omitted: ReadonlySet<TextPart>;
  readonly unknown: UnknownExtensionStyle;
}

export const FULL_VIEW: TextView = { omitted: new Set(), unknown: 'default' };

const UNKNOWN_STYLES: Readonly<Record<string, UnknownExtensionStyle>> = { ext_default: 'default', ext_error: 'error', ext_parse: 'parse', ext_dump: 'dump' };
const CA_VIEW: TextView = { omitted: new Set(['issuer', 'pubkey', 'header', 'version']), unknown: 'default' };

export function textViewFrom(options: readonly string[]): TextView | null {
  let view = FULL_VIEW;
  for (const word of options.flatMap((option) => option.split(',')).map((part) => part.trim())) {
    const name = word.replace(/^[-+]/, '').toLowerCase();
    const on = !word.startsWith('-');
    const part = TEXT_PARTS.find((candidate) => name === `no_${candidate}`);
    if (name === 'compatible') view = FULL_VIEW;
    else if (name === 'ca_default') view = on ? CA_VIEW : FULL_VIEW;
    else if (name in UNKNOWN_STYLES) view = { ...view, unknown: on ? UNKNOWN_STYLES[name] : 'default' };
    else if (part === undefined) return null;
    else {
      const omitted = new Set(view.omitted);
      if (on) omitted.add(part); else omitted.delete(part);
      view = { ...view, omitted };
    }
  }
  return view;
}

export function selectedExtensions(cert: X509Certificate, names: readonly string[]): ExtensionNode[] {
  return certificateExtensionNodes(cert).filter((extension) => names.includes(objectShortName(extension.oid)));
}

const LARGEST_LONG = 0x7fffffffffffffffn;

function serialLines(serial: string): string[] {
  const value = BigInt(`0x${serial === '' ? '0' : serial}`);
  if (value <= LARGEST_LONG) return [`        Serial Number: ${value} (0x${value.toString(16)})`];
  const hex = value.toString(16);
  return ['        Serial Number:', `            ${(hex.length % 2 === 1 ? `0${hex}` : hex).match(/../g)!.join(':')}`];
}

const spaced = (name: string): string => (name.startsWith('\n') ? name : ` ${name}`);

export const oneLineName = (name: DerNode): string => printedName(name, ONE_LINE_NAME);

export function nameLine(title: string, text: string): string {
  return `        ${title}:${spaced(text)}`;
}

export function trustLines(cert: X509Certificate): string[] {
  const trust = trustOf(cert);
  if (trust === undefined) return [];
  const uses = (names: readonly string[]): string => `  ${names.map(objectLongName).join(', ')}`;
  return [
    ...(trust.trusted === undefined ? ['No Trusted Uses.'] : ['Trusted Uses:', uses(trust.trusted)]),
    ...(trust.rejected === undefined ? ['No Rejected Uses.'] : ['Rejected Uses:', uses(trust.rejected)]),
    ...(trust.alias === undefined ? [] : [`Alias: ${trust.alias}`]),
    ...(trust.keyIdentifier === undefined ? [] : [`Key Id: ${bytesToHex(trust.keyIdentifier).toUpperCase().match(/../g)?.join(':') ?? ''}`]),
  ];
}

export function certificateText(cert: X509Certificate, nameText: (name: DerNode) => string = oneLineName, view: TextView = FULL_VIEW): string[] {
  const version = certificateVersion(cert);
  const extensions = certificateExtensionNodes(cert);
  const part = (name: TextPart, lines: () => string[]): string[] => (view.omitted.has(name) ? [] : lines());
  return [
    ...part('header', () => ['Certificate:', '    Data:']),
    ...part('version', () => [`        Version: ${version} (0x${(version - 1).toString(16)})`]),
    ...part('serial', () => serialLines(cert.serialNumber)),
    ...part('signame', () => embeddedAlgorithmLines(cert.signatureAlgorithm)),
    ...part('issuer', () => [nameLine('Issuer', nameText(parseDer(issuerNameDerOf(cert))))]),
    ...part('validity', () => [
      '        Validity', `            Not Before: ${opensslDate(cert.notBefore)}`, `            Not After : ${opensslDate(cert.notAfter)}`,
    ]),
    ...part('subject', () => [nameLine('Subject', nameText(parseDer(subjectNameDerOf(cert))))]),
    ...part('pubkey', () => publicKeyTextLines(cert.publicKey)),
    ...part('extensions', () => (extensions.length === 0 ? [] : ['        X509v3 extensions:', ...extensionTextLines(extensions, '            ', view.unknown)])),
    ...part('sigdump', () => signatureTextLines(cert.signatureAlgorithm, cert.signature)),
    ...part('aux', () => trustLines(cert)),
  ];
}

function littleEndianWord(digest: Uint8Array): string {
  return bytesToHex(Uint8Array.from([digest[3], digest[2], digest[1], digest[0]]));
}

export function nameHash(nameDer: Uint8Array): string {
  return littleEndianWord(sha1(canonicalNameBytes(parseDer(nameDer))));
}

export function oldNameHash(nameDer: Uint8Array): string {
  return littleEndianWord(md5(nameDer));
}

export function purposeLines(cert: X509Certificate): string[] {
  const facts = factsOf(cert);
  return ['Certificate purposes:', ...PURPOSES.flatMap(({ name, title }) => [false, true].map((authority) => {
    const verdict = purposeGrade(name as PurposeName, facts, authority);
    return `${title}${authority ? ' CA' : ''} : ${verdict === 1 ? 'Yes' : verdict === 0 ? 'No' : `Yes (WARNING code=${verdict})`}`;
  }))];
}
