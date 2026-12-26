import { bytesToUtf8 } from '@/crypto/encoding';
import { bitStringBytes, children, integerValue, oidValue, parseDer, TAG, timeValue, type DerNode } from '@/network/pki/der/Asn1';
import { compatibleName, ONE_LINE_NAME, printedName } from '@/network/pki/der/NamePrinting';
import { objectLongName, objectShortName } from '@/network/pki/der/objectIdentifiers';
import { colonSeparatedHex, OID, type ExtensionNode } from '@/network/pki/der/X509Der';
import { dumpAsn1 } from './Asn1Dump';
import { asn1IntegerText } from './Asn1ItemPrint';
import { continuedHex, opensslDate, opensslHexDump, shownSerial } from './OpenSslText';
import { KEY_USAGE_FLAGS, NETSCAPE_CERTIFICATE_FLAGS, REVOCATION_REASON_FLAGS, TLS_FEATURES } from './X509v3Config';

export type UnknownExtensionStyle = 'default' | 'error' | 'parse' | 'dump';

const ENTRY_REASONS: readonly string[] = [
  'Unspecified', 'Key Compromise', 'CA Compromise', 'Affiliation Changed', 'Superseded', 'Cessation Of Operation', 'Certificate Hold', '7',
  'Remove From CRL', 'Privilege Withdrawn', 'AA Compromise',
];

const printable = (bytes: Uint8Array): string =>
  Array.from(bytes, (byte) => ((byte >= 0x20 && byte <= 0x7e) || byte === 0x0a || byte === 0x0d ? String.fromCharCode(byte) : '.')).join('');

function addressText(bytes: Uint8Array): string {
  if (bytes.length === 4) return Array.from(bytes).join('.');
  if (bytes.length !== 16) return `<invalid length=${bytes.length}>`;
  return Array.from({ length: 8 }, (_, index) => ((bytes[2 * index] << 8) | bytes[2 * index + 1]).toString(16).toUpperCase()).join(':');
}

const OTHER_NAMES: Readonly<Record<string, string>> = {
  '1.3.6.1.5.5.7.8.9': 'SmtpUTF8Mailbox', '1.3.6.1.5.5.7.8.5': 'XmppAddr', '1.3.6.1.5.5.7.8.7': 'SRVName', '1.3.6.1.4.1.311.20.2.3': 'UPN',
  '1.3.6.1.5.5.7.8.8': 'NAIRealm',
};
const SERVICE_NAME = '1.3.6.1.5.5.7.8.7';

function otherNameParts(node: DerNode): { readonly oid: string; readonly value: DerNode } {
  const [type, wrapper] = children(node);
  return { oid: oidValue(type), value: children(wrapper)[0] };
}

const nodeNumber = (node: DerNode): number => node.tag & 0x1f;
const identifierOf = (node: DerNode): string => oidValue({ ...node, tag: TAG.OID });

type NamedValue = readonly [name: string | null, value: string | null];

function listedName(node: DerNode): NamedValue {
  switch (nodeNumber(node)) {
    case 0: {
      const { oid, value } = otherNameParts(node);
      const label = `othername: ${OTHER_NAMES[oid] ?? objectLongName(oid)}:`;
      return value.tag === TAG.UTF8_STRING || value.tag === TAG.IA5_STRING ? [label, bytesToUtf8(value.content)] : [label, '<unsupported>'];
    }
    case 1: return ['email', bytesToUtf8(node.content)];
    case 2: return ['DNS', bytesToUtf8(node.content)];
    case 3: return ['X400Name', '<unsupported>'];
    case 4: return ['DirName', compatibleName(children(node)[0])];
    case 5: return ['EdiPartyName', '<unsupported>'];
    case 6: return ['URI', bytesToUtf8(node.content)];
    case 7: return ['IP Address', addressText(node.content)];
    default: return ['Registered ID', objectLongName(identifierOf(node))];
  }
}

export function generalNameText(node: DerNode): string {
  switch (nodeNumber(node)) {
    case 0: {
      const { oid, value } = otherNameParts(node);
      const known = OTHER_NAMES[oid];
      const expected = oid === SERVICE_NAME ? TAG.IA5_STRING : TAG.UTF8_STRING;
      return known === undefined || value.tag !== expected ? 'othername:<unsupported>' : `othername:${known}:${bytesToUtf8(value.content)}`;
    }
    case 1: return `email:${printable(node.content)}`;
    case 2: return `DNS:${printable(node.content)}`;
    case 3: return 'X400Name:<unsupported>';
    case 4: return `DirName:${printedName(children(node)[0], ONE_LINE_NAME)}`;
    case 5: return 'EdiPartyName:<unsupported>';
    case 6: return `URI:${printable(node.content)}`;
    case 7: return `IP Address:${addressText(node.content)}`;
    default: return `Registered ID:${objectLongName(identifierOf(node))}`;
  }
}

const itemText = ([name, value]: NamedValue): string => (name === null ? value ?? '' : value === null ? name : `${name}:${value}`);

export const listedNameText = (node: DerNode): string => itemText(listedName(node));

function listed(items: readonly NamedValue[], indent: string, multiline = false): string {
  if (items.length === 0) return `${indent}<EMPTY>\n`;
  return multiline ? items.map((item) => `${indent}${itemText(item)}`).join('\n') : `${indent}${items.map(itemText).join(', ')}`;
}

function flagNames(node: DerNode, flags: readonly (readonly [string, string])[]): string[] {
  const { bytes } = node.tag === TAG.BIT_STRING ? bitStringBytes(node) : { bytes: node.content.slice(1) };
  return flags.filter((_, bit) => ((bytes[bit >> 3] ?? 0) & (0x80 >> (bit & 7))) !== 0).map(([, long]) => long);
}

function basicConstraintsText(value: DerNode, indent: string): string {
  const fields = children(value);
  const authority = fields.some((field) => field.tag === TAG.BOOLEAN && field.content[0] !== 0);
  const length = fields.find((field) => field.tag === TAG.INTEGER);
  return listed([['CA', authority ? 'TRUE' : 'FALSE'], ...(length === undefined ? [] : [['pathlen', asn1IntegerText(integerValue(length))] as const])], indent);
}

function authorityKeyText(value: DerNode, indent: string): string {
  const fields = children(value);
  return listed(fields.flatMap((field): NamedValue[] => {
    if (nodeNumber(field) === 0) return [[fields.length > 1 ? 'keyid' : null, colonSeparatedHex(field.content)]];
    return nodeNumber(field) === 1 ? children(field).map(listedName) : [['serial', colonSeparatedHex(field.content)]];
  }), indent, true);
}

const generalNamesText = (names: readonly DerNode[], indent: string): string => names.map((name) => `${indent}  ${generalNameText(name)}`).join('\n');

function pointNameText(name: DerNode, indent: string): string {
  if (nodeNumber(name) === 0) return `${indent}Full Name:\n${generalNamesText(children(name), indent)}`;
  const relative = { ...name, tag: TAG.SET };
  const wrapped: DerNode = { ...relative, tag: TAG.SEQUENCE, content: Uint8Array.of(TAG.SET, ...name.raw.slice(1)) };
  return `${indent}Relative Name:\n${indent}  ${printedName(wrapped, ONE_LINE_NAME)}\n`;
}

function reasonsText(title: string, node: DerNode, indent: string): string {
  const names = flagNames(node, REVOCATION_REASON_FLAGS);
  return `${indent}${title}:\n${indent}  ${names.length === 0 ? '<EMPTY>' : names.join(', ')}\n`;
}

function distributionPointsText(value: DerNode, indent: string): string {
  return children(value).map((point) => children(point).map((field) => {
    if (nodeNumber(field) === 0) return pointNameText(children(field)[0], indent);
    if (nodeNumber(field) === 1) return reasonsText('Reasons', field, indent);
    return `${indent}CRL Issuer:\n${generalNamesText(children(field), indent)}`;
  }).join('')).join('\n');
}

const ISSUING_FLAGS: Readonly<Record<number, string>> = { 1: 'Only User Certificates', 2: 'Only CA Certificates', 4: 'Indirect CRL', 5: 'Only Attribute Certificates' };

function issuingPointText(value: DerNode, indent: string): string {
  const fields = children(value);
  const text = [0, 1, 2, 4, 3, 5].flatMap((number) => {
    const field = fields.find((candidate) => nodeNumber(candidate) === number);
    if (field === undefined) return [];
    if (number === 0) return [pointNameText(children(field)[0], indent)];
    if (number === 3) return [reasonsText('Only Some Reasons', field, indent)];
    return field.content[0] === 0 ? [] : [`${indent}${ISSUING_FLAGS[number]}\n`];
  });
  return text.length === 0 ? `${indent}<EMPTY>\n` : text.join('');
}

function noticeText(notice: DerNode, indent: string): string {
  const fields = children(notice);
  const reference = fields.find((field) => field.tag === TAG.SEQUENCE);
  const explicit = fields.find((field) => field.tag !== TAG.SEQUENCE);
  let text = '';
  if (reference !== undefined) {
    const [organization, numbers] = children(reference);
    const listedNumbers = children(numbers).map((number) => asn1IntegerText(integerValue(number)));
    text += `${indent}Organization: ${bytesToUtf8(organization.content)}\n${indent}Number${listedNumbers.length > 1 ? 's' : ''}: ${listedNumbers.join(', ')}`;
    if (explicit !== undefined) text += '\n';
  }
  return explicit === undefined ? text : `${text}${indent}Explicit Text: ${bytesToUtf8(explicit.content)}`;
}

const QUALIFIER_CPS = '1.3.6.1.5.5.7.2.1';
const QUALIFIER_NOTICE = '1.3.6.1.5.5.7.2.2';

export function policyQualifiersText(qualifiers: DerNode, indent: string): string {
  return children(qualifiers).map((qualifier) => {
    const [type, value] = children(qualifier);
    const oid = oidValue(type);
    if (oid === QUALIFIER_CPS) return `${indent}CPS: ${bytesToUtf8(value.content)}`;
    if (oid === QUALIFIER_NOTICE) return `${indent}User Notice:\n${noticeText(value, `${indent}  `)}`;
    return `${indent}  Unknown Qualifier: ${objectLongName(oid)}`;
  }).join('\n');
}

function policiesText(value: DerNode, indent: string): string {
  return children(value).map((policy) => {
    const [identifier, qualifiers] = children(policy);
    const title = `${indent}Policy: ${objectLongName(oidValue(identifier))}`;
    return qualifiers === undefined ? title : `${title}\n${policyQualifiersText(qualifiers, `${indent}  `)}`;
  }).join('\n');
}

function constrainedAddress(content: Uint8Array): string {
  const half = content.length >= 16 ? 16 : Math.min(content.length, 4);
  return `IP:${addressText(content.slice(0, half))}/${addressText(content.slice(half))}`;
}

function nameConstraintsText(value: DerNode, indent: string): string {
  return children(value).map((tree) => `${indent}${nodeNumber(tree) === 0 ? 'Permitted' : 'Excluded'}:\n${children(tree).map((subtree) => {
    const [base] = children(subtree);
    return `${indent}  ${nodeNumber(base) === 7 ? constrainedAddress(base.content) : generalNameText(base)}`;
  }).join('\n')}`).join('\n');
}

function policyConstraintsText(value: DerNode, indent: string): string {
  return listed(children(value).map((field): NamedValue => [
    nodeNumber(field) === 0 ? 'Require Explicit Policy' : 'Inhibit Policy Mapping', asn1IntegerText(integerValue({ ...field, tag: TAG.INTEGER })),
  ]), indent);
}

function proxyText(value: DerNode, indent: string): string {
  const fields = children(value);
  const length = fields.find((field) => field.tag === TAG.INTEGER);
  const [language, policy] = children(fields[fields.length - 1]);
  const text = `${indent}Path Length Constraint: ${length === undefined ? 'infinite' : shownSerial(integerValue(length).toString(16))}\n`
    + `${indent}Policy Language: ${objectLongName(oidValue(language))}`;
  return policy === undefined ? text : `${text}\n${indent}Policy Text: ${bytesToUtf8(policy.content)}`;
}

function usagePeriodText(value: DerNode, indent: string): string {
  const dates = children(value).map((field) => `${nodeNumber(field) === 0 ? 'Not Before: ' : 'Not After: '}${opensslDate(timeValue({ ...field, tag: TAG.GENERALIZED_TIME }))}`);
  return `${indent}${dates.join(', ')}`;
}

const integerText = (value: DerNode, indent: string): string => `${indent}${asn1IntegerText(integerValue(value))}`;
const plainText = (value: DerNode, indent: string): string => `${indent}${bytesToUtf8(value.content)}`;
const accessText = (value: DerNode, indent: string): string => listed(children(value).map((access): NamedValue => {
  const [method, location] = children(access);
  const [name, shown] = listedName(location);
  return [`${objectLongName(oidValue(method))} - ${name}`, shown];
}), indent, true);
const alternativeNamesText = (value: DerNode, indent: string): string => listed(children(value).map(listedName), indent);
const flagsText = (flags: readonly (readonly [string, string])[]) => (value: DerNode, indent: string): string =>
  listed(flagNames(value, flags).map((name): NamedValue => [name, null]), indent);

type Printer = (value: DerNode, indent: string) => string;

const PRINTERS: Readonly<Record<string, Printer>> = {
  basicConstraints: basicConstraintsText, keyUsage: flagsText(KEY_USAGE_FLAGS), nsCertType: flagsText(NETSCAPE_CERTIFICATE_FLAGS),
  extendedKeyUsage: (value, indent) => listed(children(value).map((usage): NamedValue => [null, objectLongName(oidValue(usage))]), indent),
  subjectAltName: alternativeNamesText, issuerAltName: alternativeNamesText, certificateIssuer: alternativeNamesText,
  subjectKeyIdentifier: (value, indent) => `${indent}${colonSeparatedHex(value.content)}`, authorityKeyIdentifier: authorityKeyText,
  crlDistributionPoints: distributionPointsText, freshestCRL: distributionPointsText, issuingDistributionPoint: issuingPointText,
  authorityInfoAccess: accessText, subjectInfoAccess: accessText, certificatePolicies: policiesText, policyConstraints: policyConstraintsText,
  policyMappings: (value, indent) => listed(children(value).map((mapping): NamedValue => {
    const [issuer, subject] = children(mapping).map((node) => objectLongName(oidValue(node)));
    return [issuer, subject];
  }), indent),
  nameConstraints: nameConstraintsText, inhibitAnyPolicy: integerText, crlNumber: integerText, deltaCRL: integerText,
  CRLReason: (value, indent) => `${indent}${ENTRY_REASONS[value.content[0]] ?? value.content[0]}`,
  invalidityDate: (value, indent) => `${indent}${opensslDate(timeValue(value))}`, archiveCutoff: (value, indent) => `${indent}${opensslDate(timeValue(value))}`,
  holdInstructionCode: (value, indent) => `${indent}${objectLongName(oidValue(value))}`, noCheck: () => '', Nonce: (value, indent) => `${indent}${continuedHex(value.raw)}`, ct_precert_poison: (_value, indent) => `${indent}NULL`, proxyCertInfo: proxyText,
  privateKeyUsagePeriod: usagePeriodText,
  tlsfeature: (value, indent) => listed(children(value).map((feature): NamedValue => {
    const number = integerValue(feature);
    return [null, TLS_FEATURES.find(([known]) => BigInt(known) === number)?.[1] ?? asn1IntegerText(number)];
  }), indent),
  ...Object.fromEntries(['nsBaseUrl', 'nsRevocationUrl', 'nsCaRevocationUrl', 'nsRenewalUrl', 'nsCaPolicyUrl', 'nsSslServerName', 'nsComment', 'subjectSignTool']
    .map((name) => [name, plainText])),
};

function unknownText(value: Uint8Array, indent: string, style: UnknownExtensionStyle, supported: boolean): string {
  if (style === 'error') return `${indent}<${supported ? 'Parse Error' : 'Not Supported'}>`;
  if (style === 'parse') return dumpAsn1(value, { indented: true, dumpLimit: -1 }).text;
  if (style === 'dump') return opensslHexDump(value, indent).map((row) => `${row}\n`).join('');
  return `${indent}${printable(value)}`;
}

export function extensionValueText(extension: ExtensionNode, indent: string, style: UnknownExtensionStyle = 'default'): string {
  const printer = PRINTERS[objectShortName(extension.oid)];
  if (printer === undefined) return unknownText(extension.value, indent, style, false);
  try { return printer(parseDer(extension.value), indent); } catch { return unknownText(extension.value, indent, style, true); }
}

export function extensionTextLines(extensions: readonly ExtensionNode[], indent: string, style: UnknownExtensionStyle = 'default'): string[] {
  return extensions.flatMap((extension) => [
    `${indent}${objectLongName(extension.oid)}: ${extension.critical ? 'critical' : ''}`,
    ...extensionValueText(extension, `${indent}    `, style).split('\n'),
  ]);
}

export const isKeyIdentifier = ({ oid }: ExtensionNode): boolean => oid === OID.subjectKeyIdentifier || oid === OID.authorityKeyIdentifier;
