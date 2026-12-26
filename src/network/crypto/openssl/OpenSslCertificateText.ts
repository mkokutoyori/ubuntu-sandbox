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
import { isSelfSigned, type X509Certificate } from '@/network/pki/X509Certificate';
import { extensionTextLines, type UnknownExtensionStyle } from './ExtensionText';
import { embeddedAlgorithmLines, opensslDate, publicKeyTextLines, signatureTextLines } from './OpenSslText';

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

interface PurposeView {
  readonly usage: readonly string[] | undefined;
  readonly extended: readonly string[] | undefined;
  readonly extendedCritical: boolean;
  readonly authority: number;
}

function authorityLevel(cert: X509Certificate): number {
  const usage = cert.extensions?.keyUsage;
  if (usage !== undefined && !usage.includes('keyCertSign')) return 0;
  const constraints = cert.extensions?.basicConstraints;
  if (constraints !== undefined) return constraints.cA ? 1 : 0;
  if (certificateVersion(cert) === 1 && isSelfSigned(cert)) return 3;
  return usage !== undefined ? 4 : 0;
}

const lacksUsage = (view: PurposeView, ...names: readonly string[]): boolean =>
  view.usage !== undefined && !names.some((name) => view.usage!.includes(name));
const lacksExtended = (view: PurposeView, ...names: readonly string[]): boolean =>
  view.extended !== undefined && !names.some((name) => view.extended!.includes(name));

const sslServer = (view: PurposeView, ca: boolean): number => {
  if (lacksExtended(view, 'serverAuth')) return 0;
  if (ca) return view.authority;
  return lacksUsage(view, 'digitalSignature', 'keyEncipherment', 'keyAgreement') ? 0 : 1;
};

const mail = (view: PurposeView, ca: boolean, ...usages: readonly string[]): number => {
  if (lacksExtended(view, 'emailProtection')) return 0;
  if (ca) return view.authority;
  return lacksUsage(view, ...usages) ? 0 : 1;
};

const timeStamping = (view: PurposeView, ca: boolean): number => {
  if (ca) return view.authority;
  const usage = view.usage;
  if (usage !== undefined && (usage.some((name) => name !== 'digitalSignature' && name !== 'nonRepudiation') || usage.length === 0)) return 0;
  return view.extended?.length === 1 && view.extended[0] === 'timeStamping' && view.extendedCritical ? 1 : 0;
};

const PURPOSES: readonly (readonly [string, (view: PurposeView, ca: boolean) => number])[] = [
  ['SSL client', (view, ca) => {
    if (lacksExtended(view, 'clientAuth')) return 0;
    if (ca) return view.authority;
    return lacksUsage(view, 'digitalSignature', 'keyAgreement') ? 0 : 1;
  }],
  ['SSL server', sslServer],
  ['Netscape SSL server', (view, ca) => (ca || sslServer(view, ca) === 0 ? sslServer(view, ca) : lacksUsage(view, 'keyEncipherment') ? 0 : 1)],
  ['S/MIME signing', (view, ca) => mail(view, ca, 'digitalSignature', 'nonRepudiation')],
  ['S/MIME encryption', (view, ca) => mail(view, ca, 'keyEncipherment')],
  ['CRL signing', (view, ca) => (ca ? view.authority : lacksUsage(view, 'cRLSign') ? 0 : 1)],
  ['Any Purpose', () => 1],
  ['OCSP helper', (view, ca) => (ca ? view.authority : 1)],
  ['Time Stamp signing', timeStamping],
];

export function purposeLines(cert: X509Certificate): string[] {
  const view: PurposeView = {
    usage: cert.extensions?.keyUsage, extended: cert.extensions?.extKeyUsage, authority: authorityLevel(cert),
    extendedCritical: cert.extensions?.criticalExtensions?.includes('extendedKeyUsage') ?? false,
  };
  return ['Certificate purposes:', ...PURPOSES.flatMap(([name, check]) => [false, true].map((ca) => {
    const verdict = check(view, ca);
    return `${name}${ca ? ' CA' : ''} : ${verdict === 1 ? 'Yes' : verdict === 0 ? 'No' : `Yes (WARNING code=${verdict})`}`;
  }))];
}
