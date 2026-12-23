import { bytesToHex, bytesToUtf8 } from '@/crypto/encoding';
import { md5, sha1 } from '@/crypto/hash';
import { children, integerValue, oidValue, parseDer, TAG, type DerNode } from '@/network/pki/der/Asn1';
import { canonicalNameBytes, decodeName, opensslDistinguishedName } from '@/network/pki/der/DistinguishedName';
import {
  certificateExtensionNodes, certificateVersion, extendedKeyUsageName, colonSeparatedHex, keyUsageNames, OID, type ExtensionNode,
} from '@/network/pki/der/X509Der';
import { isSelfSigned, type X509Certificate } from '@/network/pki/X509Certificate';
import { opensslDate, publicKeyTextLines, signatureTextLines } from './OpenSslText';

interface ExtensionName { readonly short: string; readonly long: string }

const EXTENSION_NAMES: Readonly<Record<string, ExtensionName>> = {
  [OID.subjectKeyIdentifier]: { short: 'subjectKeyIdentifier', long: 'X509v3 Subject Key Identifier' },
  [OID.keyUsage]: { short: 'keyUsage', long: 'X509v3 Key Usage' },
  [OID.subjectAltName]: { short: 'subjectAltName', long: 'X509v3 Subject Alternative Name' },
  '2.5.29.18': { short: 'issuerAltName', long: 'X509v3 Issuer Alternative Name' },
  [OID.basicConstraints]: { short: 'basicConstraints', long: 'X509v3 Basic Constraints' },
  '2.5.29.30': { short: 'nameConstraints', long: 'X509v3 Name Constraints' },
  [OID.crlDistributionPoints]: { short: 'crlDistributionPoints', long: 'X509v3 CRL Distribution Points' },
  '2.5.29.32': { short: 'certificatePolicies', long: 'X509v3 Certificate Policies' },
  [OID.authorityKeyIdentifier]: { short: 'authorityKeyIdentifier', long: 'X509v3 Authority Key Identifier' },
  [OID.extKeyUsage]: { short: 'extendedKeyUsage', long: 'X509v3 Extended Key Usage' },
  [OID.authorityInfoAccess]: { short: 'authorityInfoAccess', long: 'Authority Information Access' },
};

const KEY_USAGE_TEXT: Readonly<Record<string, string>> = {
  digitalSignature: 'Digital Signature', nonRepudiation: 'Non Repudiation', keyEncipherment: 'Key Encipherment',
  dataEncipherment: 'Data Encipherment', keyAgreement: 'Key Agreement', keyCertSign: 'Certificate Sign', cRLSign: 'CRL Sign',
  encipherOnly: 'Encipher Only', decipherOnly: 'Decipher Only',
};

const EXTENDED_KEY_USAGE_TEXT: Readonly<Record<string, string>> = {
  serverAuth: 'TLS Web Server Authentication', clientAuth: 'TLS Web Client Authentication', codeSigning: 'Code Signing',
  emailProtection: 'E-mail Protection', timeStamping: 'Time Stamping', OCSPSigning: 'OCSP Signing', anyExtendedKeyUsage: 'Any Extended Key Usage',
};

function addressText(bytes: Uint8Array): string {
  if (bytes.length === 4) return Array.from(bytes).join('.');
  const groups: string[] = [];
  for (let i = 0; i < bytes.length; i += 2) groups.push(((bytes[i] << 8) | bytes[i + 1]).toString(16).toUpperCase());
  return groups.join(':');
}

function generalNameText(node: DerNode): string {
  const kind = node.tag & 0x1f;
  if (kind === 1) return `email:${bytesToUtf8(node.content)}`;
  if (kind === 2) return `DNS:${bytesToUtf8(node.content)}`;
  if (kind === 4) return `DirName:${opensslDistinguishedName(decodeName(children(node)[0]))}`;
  if (kind === 6) return `URI:${bytesToUtf8(node.content)}`;
  if (kind === 7) return `IP Address:${addressText(node.content)}`;
  if (kind === 8) return `Registered ID:${oidValue(node)}`;
  return 'othername: <unsupported>';
}

function authorityKeyLines(value: DerNode): string[] {
  const fields = children(value);
  const alone = fields.length === 1;
  return fields.flatMap((field) => {
    const kind = field.tag & 0x1f;
    if (kind === 0) return [`${alone ? '' : 'keyid:'}${colonSeparatedHex(field.content)}`];
    if (kind === 1) return children(field).map(generalNameText);
    return [`serial:${colonSeparatedHex(field.content)}`];
  });
}

function basicConstraintsText(value: DerNode): string {
  const fields = children(value);
  const ca = fields.some((field) => field.tag === TAG.BOOLEAN && field.content[0] !== 0);
  const length = fields.find((field) => field.tag === TAG.INTEGER);
  return `CA:${ca ? 'TRUE' : 'FALSE'}${length === undefined ? '' : `, pathlen:${integerValue(length)}`}`;
}

function valueLines(extension: ExtensionNode): string[] {
  const value = parseDer(extension.value);
  switch (extension.oid) {
    case OID.basicConstraints: return [basicConstraintsText(value)];
    case OID.keyUsage: return [keyUsageNames(value).map((name) => KEY_USAGE_TEXT[name] ?? name).join(', ')];
    case OID.extKeyUsage:
      return [children(value).map((node) => extendedKeyUsageName(oidValue(node))).map((name) => EXTENDED_KEY_USAGE_TEXT[name] ?? name).join(', ')];
    case OID.subjectAltName: return [children(value).map(generalNameText).join(', ')];
    case OID.subjectKeyIdentifier: return [colonSeparatedHex(value.content)];
    case OID.authorityKeyIdentifier: return authorityKeyLines(value);
    case OID.crlDistributionPoints:
      return children(value).flatMap((point) => ['Full Name:', ...children(children(children(point)[0])[0]).map((name) => `  ${generalNameText(name)}`)]);
    case OID.authorityInfoAccess:
      return children(value).map((access) => {
        const [method, location] = children(access);
        return `${oidValue(method) === OID.ocsp ? 'OCSP' : 'CA Issuers'} - ${generalNameText(location)}`;
      });
    default: return [Array.from(extension.value, (byte) => (byte >= 0x20 && byte <= 0x7e ? String.fromCharCode(byte) : '.')).join('')];
  }
}

export function extensionTextLines(extensions: readonly ExtensionNode[], indent: string): string[] {
  return extensions.flatMap((extension) => [
    `${indent}${EXTENSION_NAMES[extension.oid]?.long ?? extension.oid}: ${extension.critical ? 'critical' : ''}`,
    ...valueLines(extension).map((line) => `${indent}    ${line}`),
  ]);
}

export function selectedExtensions(cert: X509Certificate, names: readonly string[]): ExtensionNode[] {
  return certificateExtensionNodes(cert).filter((extension) => names.includes(EXTENSION_NAMES[extension.oid]?.short ?? ''));
}

const LARGEST_LONG = 0x7fffffffffffffffn;

function serialLines(serial: string): string[] {
  const value = BigInt(`0x${serial === '' ? '0' : serial}`);
  if (value <= LARGEST_LONG) return [`        Serial Number: ${value} (0x${value.toString(16)})`];
  const hex = value.toString(16);
  return ['        Serial Number:', `            ${(hex.length % 2 === 1 ? `0${hex}` : hex).match(/../g)!.join(':')}`];
}

export function certificateText(cert: X509Certificate, nameText: (name: string) => string = opensslDistinguishedName): string[] {
  const version = certificateVersion(cert);
  const extensions = certificateExtensionNodes(cert);
  return [
    'Certificate:',
    '    Data:',
    `        Version: ${version} (0x${(version - 1).toString(16)})`,
    ...serialLines(cert.serialNumber),
    `        Signature Algorithm: ${cert.signatureAlgorithm}`,
    `        Issuer: ${nameText(cert.issuer)}`,
    '        Validity',
    `            Not Before: ${opensslDate(cert.notBefore)}`,
    `            Not After : ${opensslDate(cert.notAfter)}`,
    `        Subject: ${nameText(cert.subject)}`,
    ...publicKeyTextLines(cert.publicKey),
    ...(extensions.length === 0 ? [] : ['        X509v3 extensions:', ...extensionTextLines(extensions, '            ')]),
    ...signatureTextLines(cert.signatureAlgorithm, cert.signature),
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
