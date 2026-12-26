import { concatBytes, fileTextToBytes, utf8ToBytes } from '@/crypto/encoding';
import { children, der, parseDer, TAG } from '@/network/pki/der/Asn1';
import { encodeName, renderDistinguishedName, splitDistinguishedName } from '@/network/pki/der/DistinguishedName';
import { objectByText } from '@/network/pki/der/objectIdentifiers';
import {
  canonicalSerial, certificateExtensionNodes, extensionNodeList, extensionsFromNodes, OID, subjectPublicKeyBitsOf, type ExtensionNode,
} from '@/network/pki/der/X509Der';
import type { PkiPublicKey } from '@/network/pki/PkiKeyPair';
import type { X509Certificate, X509CertificateFields } from '@/network/pki/X509Certificate';
import { sha1 } from '@/crypto/hash';
import { asn1LibraryError } from './Asn1Dump';
import { Asn1GenerationError, generateAsn1 } from './Asn1Generate';
import {
  bitString, BMP_STRING, booleanOf, ExtensionSyntaxError, generalName, hexadecimalBytes, ia5Text, integerOf, itemData, locatedItemData, nameAttributes,
  namedGeneralNames, nameIs, objectNamed, parseValueList, refuseExtension, sectionItems, taggedText, UNKNOWN_OBJECT_NAME, v3Error, VISIBLE_STRING, type ListItem,
} from './ExtensionSyntax';
import type { ConfigFile } from './OpenSslConfig';
import type { QueuedError } from './OpenSslErrorQueue';

export type CertificateExtensions = NonNullable<X509CertificateFields['extensions']>;

export interface ExtensionSubject {
  readonly name: string;
  readonly publicKey: PkiPublicKey;
}

export interface OwnIssuer {
  readonly name: string;
  readonly serialNumber: string;
  readonly signingKey?: PkiPublicKey;
}

export interface ExtensionContext {
  readonly subject?: ExtensionSubject;
  readonly issuer?: X509Certificate;
  readonly ownIssuer?: OwnIssuer;
  readonly selfSigned?: boolean;
  readonly checkOnly?: boolean;
  readonly readFile?: (path: string) => string | null;
}

export type ExtensionBuild =
  | { readonly ok: true; readonly nodes: readonly ExtensionNode[] }
  | { readonly ok: false; readonly queue: readonly QueuedError[] };

interface Construction {
  readonly config: ConfigFile;
  readonly context: ExtensionContext;
  readonly present: readonly ExtensionNode[];
}

type ListBuilder = (items: readonly ListItem[], construction: Construction) => Uint8Array;
type TextBuilder = (value: string, construction: Construction) => Uint8Array;
type ExtensionMethod = { readonly list: ListBuilder } | { readonly text: TextBuilder };

const EMPTY_OCTETS = der.octetString(new Uint8Array(0));

export const KEY_USAGE_FLAGS: readonly (readonly [short: string, long: string])[] = [
  ['digitalSignature', 'Digital Signature'], ['nonRepudiation', 'Non Repudiation'], ['keyEncipherment', 'Key Encipherment'],
  ['dataEncipherment', 'Data Encipherment'], ['keyAgreement', 'Key Agreement'], ['keyCertSign', 'Certificate Sign'], ['cRLSign', 'CRL Sign'],
  ['encipherOnly', 'Encipher Only'], ['decipherOnly', 'Decipher Only'],
];

export const NETSCAPE_CERTIFICATE_FLAGS: readonly (readonly [short: string, long: string])[] = [
  ['client', 'SSL Client'], ['server', 'SSL Server'], ['email', 'S/MIME'], ['objsign', 'Object Signing'], ['reserved', 'Unused'],
  ['sslCA', 'SSL CA'], ['emailCA', 'S/MIME CA'], ['objCA', 'Object Signing CA'],
];

export const REVOCATION_REASON_FLAGS: readonly (readonly [short: string, long: string])[] = [
  ['unused', 'Unused'], ['keyCompromise', 'Key Compromise'], ['CACompromise', 'CA Compromise'], ['affiliationChanged', 'Affiliation Changed'],
  ['superseded', 'Superseded'], ['cessationOfOperation', 'Cessation Of Operation'], ['certificateHold', 'Certificate Hold'],
  ['privilegeWithdrawn', 'Privilege Withdrawn'], ['AACompromise', 'AA Compromise'],
];

export const TLS_FEATURES: readonly (readonly [number: number, name: string])[] = [[5, 'status_request'], [17, 'status_request_v2']];

export function publicKeyHash(key: PkiPublicKey): Uint8Array {
  return sha1(subjectPublicKeyBitsOf(key));
}

const flagList = (flags: readonly (readonly [string, string])[]): ListBuilder => (items) => bitString(items.map(({ name }) => {
  const bit = flags.findIndex(([short, long]) => short === name || long === name);
  return bit < 0 ? refuseExtension(v3Error('unknown bit string argument', 'v2i_ASN1_BIT_STRING', 'v3_bitst', 84, name)) : bit;
}));

const basicConstraints: ListBuilder = (items) => {
  let authority = false;
  let pathLength: bigint | undefined;
  for (const item of items) {
    if (item.name === 'CA') authority = booleanOf(item);
    else if (item.name === 'pathlen') pathLength = integerOf(item.value, itemData(item));
    else return refuseExtension(v3Error('invalid name', 'v2i_BASIC_CONSTRAINTS', 'v3_bcons', 76, itemData(item)));
  }
  return der.sequence(...(authority ? [der.boolean(true)] : []), ...(pathLength === undefined ? [] : [der.integer(pathLength)]));
};

const extendedKeyUsage: ListBuilder = (items) => der.sequence(...items.map(({ name, value }) => {
  const usage = value ?? name;
  return der.oid(objectNamed(usage, v3Error('invalid object identifier', 'v2i_EXTENDED_KEY_USAGE', 'v3_extku', 95, usage)));
}));

const informationAccess: ListBuilder = (items, { config }) => der.sequence(...items.map((item) => {
  const separator = item.name.indexOf(';');
  if (separator < 0) return refuseExtension(v3Error('invalid syntax', 'v2i_AUTHORITY_INFO_ACCESS', 'v3_info', 126));
  const method = item.name.slice(0, separator);
  const location = generalName({ name: item.name.slice(separator + 1), value: item.value }, config);
  return der.sequence(der.oid(objectNamed(method, v3Error('bad object', 'v2i_AUTHORITY_INFO_ACCESS', 'v3_info', 139, `value=${method}`))), location);
}));

const subjectAlternativeName: ListBuilder = (items, { config, context }) => der.sequence(...items.flatMap((item) => {
  if (!nameIs(item.name, 'email') || (item.value !== 'copy' && item.value !== 'move')) return [generalName(item, config)];
  if (context.checkOnly) return [];
  if (context.subject === undefined) return refuseExtension(v3Error('no subject details', 'copy_email', 'v3_san', 433));
  return splitDistinguishedName(context.subject.name).filter(({ type }) => type === 'emailAddress').map(({ value }) => der.implicit(1, utf8ToBytes(value)));
}));

const issuerAlternativeName: ListBuilder = (items, { config, context }) => der.sequence(...items.flatMap((item) => {
  if (!nameIs(item.name, 'issuer') || item.value !== 'copy') return [generalName(item, config)];
  if (context.checkOnly) return [];
  if (context.issuer === undefined && context.ownIssuer === undefined) return refuseExtension(v3Error('no issuer details', 'copy_issuer', 'v3_san', 347));
  const names = context.issuer === undefined ? undefined : certificateExtensionNodes(context.issuer).find(({ oid }) => oid === OID.subjectAltName);
  return names === undefined ? [] : children(parseDer(names.value)).map((node) => node.raw);
}));

function issuerKeyIdentifier({ context, present }: Construction): Uint8Array | null {
  const candidates = context.issuer !== undefined ? certificateExtensionNodes(context.issuer) : context.selfSigned === true ? present : [];
  const known = candidates.find(({ oid }) => oid === OID.subjectKeyIdentifier);
  if (known !== undefined) return parseDer(known.value).content;
  return context.issuer === undefined && context.ownIssuer?.signingKey !== undefined ? publicKeyHash(context.ownIssuer.signingKey) : null;
}

const authorityKeyIdentifier: ListBuilder = (items, construction) => {
  const { context } = construction;
  if (items.length === 1 && items[0].name === 'none') return der.sequence();
  const wanted = { keyid: 0, issuer: 0 };
  for (const { name, value } of items) {
    if (name !== 'keyid' && name !== 'issuer') return refuseExtension(v3Error('unknown option', 'v2i_AUTHORITY_KEYID', 'v3_akid', 131, `name=${name}`));
    wanted[name] = value === 'always' ? 2 : 1;
  }
  if (context.checkOnly) return der.sequence();
  if (context.issuer === undefined && context.ownIssuer === undefined) return refuseExtension(v3Error('no issuer certificate', 'v2i_AUTHORITY_KEYID', 'v3_akid', 145));
  let keyIdentifier: Uint8Array | null = null;
  if (wanted.keyid === 2 || (wanted.keyid === 1 && context.selfSigned !== true)) {
    keyIdentifier = issuerKeyIdentifier(construction);
    if ((wanted.keyid === 2 || wanted.issuer === 0) && (keyIdentifier === null || keyIdentifier.length === 0)) {
      return refuseExtension(v3Error('unable to get issuer keyid', 'v2i_AUTHORITY_KEYID', 'v3_akid', 177));
    }
  }
  const named = wanted.issuer === 2 || (wanted.issuer === 1 && keyIdentifier === null);
  const issuerName = context.issuer?.issuer ?? context.ownIssuer!.name;
  const serial = context.issuer?.serialNumber ?? context.ownIssuer!.serialNumber;
  return der.sequence(
    ...(keyIdentifier === null ? [] : [der.implicit(0, keyIdentifier)]),
    ...(named ? [der.implicit(1, der.explicit(4, encodeName(issuerName)), true), der.implicit(2, parseDer(der.integer(BigInt(`0x${canonicalSerial(serial)}`))).content)] : []),
  );
};

const subjectKeyIdentifier: TextBuilder = (value, { context }) => {
  if (value === 'none') return EMPTY_OCTETS;
  if (value !== 'hash') return der.octetString(hexadecimalBytes(value));
  if (context.checkOnly) return EMPTY_OCTETS;
  if (context.subject === undefined) return refuseExtension(v3Error('no subject details', 's2i_skey_id', 'v3_skid', 104));
  return der.octetString(publicKeyHash(context.subject.publicKey));
};

function relativeName(section: string, config: ConfigFile): Uint8Array {
  const items = sectionItems(config, section);
  if (items === null) return refuseExtension(v3Error('section not found', 'set_dist_point_name', 'v3_crld', 87));
  const sets = children(parseDer(encodeName(renderDistinguishedName(nameAttributes(items)))));
  if (sets.length === 0) return refuseExtension();
  if (sets.length > 1) return refuseExtension(v3Error('invalid multiple rdns', 'set_dist_point_name', 'v3_crld', 102));
  return der.implicit(1, sets[0].content, true);
}

function reasonFlags(value: string | null): Uint8Array {
  const flags = parseValueList(value ?? '').map(({ name }) => {
    const bit = REVOCATION_REASON_FLAGS.findIndex(([short]) => short === name);
    return bit < 0 ? refuseExtension() : bit;
  });
  return bitString(flags).slice(2);
}

class DistributionPointName {
  encoded: Uint8Array | null = null;

  constructor(private readonly config: ConfigFile) {}

  accept({ name, value }: ListItem): boolean {
    if (name !== 'fullname' && name !== 'relativename') return false;
    const built = name === 'fullname' ? der.implicit(0, concatBytes(namedGeneralNames(value ?? '', this.config)), true) : relativeName(value ?? '', this.config);
    if (this.encoded !== null) return refuseExtension(v3Error('distpoint already set', 'set_dist_point_name', 'v3_crld', 109));
    this.encoded = der.explicit(0, built);
    return true;
  }
}

function distributionPoint(items: readonly ListItem[], config: ConfigFile): Uint8Array {
  const point = new DistributionPointName(config);
  let reasons: Uint8Array | null = null;
  let issuer: Uint8Array | null = null;
  for (const item of items) {
    if (point.accept(item)) continue;
    if (item.name === 'reasons') reasons = der.implicit(1, reasonFlags(item.value));
    else if (item.name === 'CRLissuer') issuer = der.implicit(2, concatBytes(namedGeneralNames(item.value ?? '', config)), true);
  }
  return der.sequence(...[point.encoded, reasons, issuer].filter((part) => part !== null));
}

const distributionPoints: ListBuilder = (items, { config }) => der.sequence(...items.map((item) => {
  if (item.value !== null) return der.sequence(der.explicit(0, der.implicit(0, generalName(item, config), true)));
  const section = sectionItems(config, item.name);
  return section === null ? refuseExtension() : distributionPoint(section, config);
}));

const ISSUING_POINT_FLAGS: Readonly<Record<string, number>> = { onlyuser: 1, onlyCA: 2, indirectCRL: 4, onlyAA: 5 };

const issuingDistributionPoint: ListBuilder = (items, { config }) => {
  const point = new DistributionPointName(config);
  const fields = new Map<number, Uint8Array>();
  for (const item of items) {
    if (point.accept(item)) continue;
    const flag = ISSUING_POINT_FLAGS[item.name];
    if (flag !== undefined) {
      if (booleanOf(item)) fields.set(flag, der.implicit(flag, Uint8Array.of(0xff)));
      else fields.delete(flag);
    } else if (item.name === 'onlysomereasons') fields.set(3, der.implicit(3, reasonFlags(item.value)));
    else return refuseExtension(v3Error('invalid name', 'v2i_idp', 'v3_crld', 394, itemData(item)));
  }
  return der.sequence(...(point.encoded === null ? [] : [point.encoded]), ...[1, 2, 3, 4, 5].flatMap((tag) => fields.get(tag) ?? []));
};

const DISPLAY_TEXT_TAGS: Readonly<Record<string, number>> = {
  UTF8: TAG.UTF8_STRING, UTF8String: TAG.UTF8_STRING, BMP: BMP_STRING, BMPSTRING: BMP_STRING, VISIBLE: VISIBLE_STRING, VISIBLESTRING: VISIBLE_STRING,
};

function displayText(value: string): Uint8Array {
  const separator = value.indexOf(':');
  const tag = separator < 0 ? undefined : DISPLAY_TEXT_TAGS[value.slice(0, separator)];
  return tag === undefined ? taggedText(VISIBLE_STRING, value) : taggedText(tag, value.slice(separator + 1));
}

const QUALIFIER_CPS = '1.3.6.1.5.5.7.2.1';
const QUALIFIER_NOTICE = '1.3.6.1.5.5.7.2.2';

function userNotice(items: readonly ListItem[], ia5Organization: boolean): Uint8Array {
  let organization: Uint8Array | null = null;
  let numbers: bigint[] = [];
  let referenced = false;
  let text: Uint8Array | null = null;
  for (const item of items) {
    if (item.name === 'explicitText') text = displayText(item.value ?? '');
    else if (item.name === 'organization') {
      referenced = true;
      organization = taggedText(ia5Organization ? TAG.IA5_STRING : VISIBLE_STRING, item.value ?? '');
    } else if (item.name === 'noticeNumbers') {
      referenced = true;
      let listed: ListItem[];
      try { listed = parseValueList(item.value ?? ''); } catch (error) {
        const queue = error instanceof ExtensionSyntaxError ? error.queue : [];
        return refuseExtension(...queue, v3Error('invalid numbers', 'notice_section', 'v3_cpols', 340, itemData(item)));
      }
      numbers = [...numbers, ...listed.map(({ name }) => withRefusal(() => integerOf(name), v3Error('invalid number', 'nref_nos', 'v3_cpols', 382)))];
    } else return refuseExtension(v3Error('invalid option', 'notice_section', 'v3_cpols', 350, itemData(item)));
  }
  const reference = der.sequence(organization ?? taggedText(VISIBLE_STRING, ''), der.sequence(...numbers.map(der.integer)));
  return der.sequence(der.oid(QUALIFIER_NOTICE), der.sequence(...(referenced ? [reference] : []), ...(text === null ? [] : [text])));
}

function withRefusal<T>(build: () => T, wrapped: QueuedError): T {
  try { return build(); } catch (error) {
    if (error instanceof ExtensionSyntaxError) return refuseExtension(...error.queue, wrapped);
    throw error;
  }
}

function policySection(items: readonly ListItem[], config: ConfigFile, ia5Organization: boolean): Uint8Array {
  let policy: string | null = null;
  const qualifiers: Uint8Array[] = [];
  for (const item of items) {
    const value = item.value ?? '';
    if (item.name === 'policyIdentifier') {
      policy = objectNamed(value, v3Error('invalid object identifier', 'policy_section', 'v3_cpols', 182, locatedItemData(item)));
    } else if (nameIs(item.name, 'CPS')) qualifiers.push(der.sequence(der.oid(QUALIFIER_CPS), ia5Text(value)));
    else if (nameIs(item.name, 'userNotice')) {
      if (!value.startsWith('@')) return refuseExtension(v3Error('expected a section name', 'policy_section', 'v3_cpols', 207, locatedItemData(item)));
      const notice = sectionItems(config, value.slice(1));
      if (notice === null) return refuseExtension(v3Error('invalid section', 'policy_section', 'v3_cpols', 213, locatedItemData(item)));
      qualifiers.push(userNotice(notice, ia5Organization));
    } else return refuseExtension(v3Error('invalid option', 'policy_section', 'v3_cpols', 227, locatedItemData(item)));
  }
  if (policy === null) return refuseExtension(ZERO_CONTENT, ENCODING_FAILURE);
  return der.sequence(der.oid(policy), ...(qualifiers.length === 0 ? [] : [der.sequence(...qualifiers)]));
}

const ZERO_CONTENT = asn1LibraryError(222, 'asn1_template_ex_i2d', 'illegal zero content', 'tasn_enc.c', 353);
const ENCODING_FAILURE: QueuedError = {
  code: 0x110c0100, library: 'X509 V3 routines', routine: 'do_ext_i2d', reason: 'malloc failure', file: '../crypto/x509/v3_conf.c', line: 178,
};

const X509V3_LIBRARY = (routine: string, line: number): QueuedError => ({
  code: 0x11080022, library: 'X509 V3 routines', routine, reason: 'X509 V3 lib', file: '../crypto/x509/v3_cpols.c', line,
});

const certificatePolicies: TextBuilder = (value, { config }) => {
  const items = withRefusal(() => parseValueList(value), X509V3_LIBRARY('r2i_certpol', 102));
  let ia5Organization = false;
  return der.sequence(...items.flatMap((item) => {
    if (item.value !== null) return refuseExtension(v3Error('invalid policy identifier', 'r2i_certpol', 'v3_cpols', 116, itemData(item)));
    if (item.name === 'ia5org') { ia5Organization = true; return []; }
    if (item.name.startsWith('@')) {
      const section = sectionItems(config, item.name.slice(1));
      if (section === null) return refuseExtension(v3Error('invalid section', 'r2i_certpol', 'v3_cpols', 129, item.name));
      return [policySection(section, config, ia5Organization)];
    }
    return [der.sequence(der.oid(objectNamed(item.name, v3Error('invalid object identifier', 'r2i_certpol', 'v3_cpols', 139, item.name))))];
  }));
};

const policyConstraints: ListBuilder = (items) => {
  const fields = new Map<number, Uint8Array>();
  for (const item of items) {
    const tag = item.name === 'requireExplicitPolicy' ? 0 : item.name === 'inhibitPolicyMapping' ? 1 : null;
    if (tag === null) return refuseExtension(v3Error('invalid name', 'v2i_POLICY_CONSTRAINTS', 'v3_pcons', 76, item.name));
    fields.set(tag, der.implicit(tag, parseDer(der.integer(integerOf(item.value, itemData(item)))).content));
  }
  if (fields.size === 0) return refuseExtension(v3Error('illegal empty extension', 'v2i_POLICY_CONSTRAINTS', 'v3_pcons', 83));
  return der.sequence(...[0, 1].flatMap((tag) => fields.get(tag) ?? []));
};

const policyMappings: ListBuilder = (items) => der.sequence(...items.map(({ name, value }) => {
  if (value === null) return refuseExtension(v3Error('invalid object identifier', 'v2i_POLICY_MAPPINGS', 'v3_pmaps', 83, name));
  const known = [name, value].map((text) => objectByText(text)?.oid);
  if (known.includes(undefined)) {
    const unnamed = [name, value].filter((text, index) => known[index] === undefined && !/^\d/.test(text)).map(() => UNKNOWN_OBJECT_NAME);
    return refuseExtension(...unnamed, v3Error('invalid object identifier', 'v2i_POLICY_MAPPINGS', 'v3_pmaps', 90, name));
  }
  return der.sequence(...known.map((oid) => der.oid(oid!)));
}));

const nameConstraints: ListBuilder = (items, { config }) => {
  const trees: [Uint8Array[], Uint8Array[]] = [[], []];
  for (const { name, value } of items) {
    const kind = name.startsWith('permitted') && name.length > 9 ? 0 : name.startsWith('excluded') && name.length > 8 ? 1 : null;
    if (kind === null) return refuseExtension(v3Error('invalid syntax', 'v2i_NAME_CONSTRAINTS', 'v3_ncons', 145));
    trees[kind].push(der.sequence(generalName({ name: name.slice(kind === 0 ? 10 : 9), value }, config, true)));
  }
  return der.sequence(...trees.flatMap((tree, tag) => (tree.length === 0 ? [] : [der.implicit(tag, concatBytes(tree), true)])));
};

const tlsFeature: ListBuilder = (items) => der.sequence(...items.map((item) => {
  const text = item.value ?? item.name;
  const named = TLS_FEATURES.find(([, name]) => name === text.toLowerCase());
  if (named !== undefined) return der.integer(BigInt(named[0]));
  if (!/^\s*\+?\d+$/.test(text) || Number(text) > 0xffff) return refuseExtension(v3Error('invalid syntax', 'v2i_TLS_FEATURE', 'v3_tlsf', 119, itemData(item)));
  return der.integer(BigInt(text.trim()));
}));

const PROXY_LANGUAGES_WITHOUT_POLICY: ReadonlySet<string> = new Set(['1.3.6.1.5.5.7.21.1', '1.3.6.1.5.5.7.21.2']);

const proxyCertificateInformation: TextBuilder = (value, { config, context }) => {
  let language: string | null = null;
  let pathLength: bigint | null = null;
  let policy: Uint8Array | null = null;
  const accept = (item: ListItem, repeats = 1): void => {
    const refusal = (reason: Parameters<typeof v3Error>[0], line: number): QueuedError =>
      v3Error(reason, 'process_pci_value', 'v3_pci', line, locatedItemData(item).repeat(repeats));
    const text = item.value ?? '';
    if (item.name === 'language') {
      if (language !== null) refuseExtension(refusal('policy language already defined', 93));
      language = objectNamed(text, refusal('invalid object identifier', 98));
    } else if (item.name === 'pathlen') {
      if (pathLength !== null) refuseExtension(refusal('policy path length already defined', 104));
      pathLength = withRefusal(() => integerOf(item.value, itemData(item)), refusal('policy path length', 110));
    } else if (item.name === 'policy') {
      const [, kind, body] = /^(hex|file|text):(.*)$/s.exec(text) ?? [];
      if (kind === undefined) refuseExtension(refusal('incorrect policy syntax tag', 220));
      const added = kind === 'hex' ? hexadecimalBytes(body) : kind === 'text' ? utf8ToBytes(body) : fileTextToBytes(context.readFile?.(body) ?? refuseExtension());
      policy = concatBytes([...(policy === null ? [] : [policy]), added]);
    }
  };
  for (const item of parseValueList(value)) {
    if (!item.name.startsWith('@')) {
      if (item.value === null) refuseExtension(v3Error('invalid proxy policy setting', 'r2i_pci', 'v3_pci', 254, locatedItemData(item)));
      accept(item, 2);
      continue;
    }
    const section = sectionItems(config, item.name.slice(1));
    if (section === null) refuseExtension(v3Error('invalid section', 'r2i_pci', 'v3_pci', 264, locatedItemData(item)));
    section!.forEach((entry) => accept(entry));
  }
  if (language === null) return refuseExtension(v3Error('no proxy cert policy language defined', 'r2i_pci', 'v3_pci', 286));
  if (PROXY_LANGUAGES_WITHOUT_POLICY.has(language) && policy !== null) {
    return refuseExtension(v3Error('policy when proxy language requires no policy', 'r2i_pci', 'v3_pci', 292));
  }
  return der.sequence(
    ...(pathLength === null ? [] : [der.integer(pathLength)]), der.sequence(der.oid(language), ...(policy === null ? [] : [der.octetString(policy)])),
  );
};

const plainText = (tag: number): ExtensionMethod => ({ text: (value) => taggedText(tag, value) });

const METHODS: Readonly<Record<string, ExtensionMethod>> = {
  basicConstraints: { list: basicConstraints }, keyUsage: { list: flagList(KEY_USAGE_FLAGS) }, extendedKeyUsage: { list: extendedKeyUsage },
  subjectAltName: { list: subjectAlternativeName }, issuerAltName: { list: issuerAlternativeName },
  authorityInfoAccess: { list: informationAccess }, subjectInfoAccess: { list: informationAccess },
  subjectKeyIdentifier: { text: subjectKeyIdentifier }, authorityKeyIdentifier: { list: authorityKeyIdentifier },
  crlDistributionPoints: { list: distributionPoints }, freshestCRL: { list: distributionPoints }, issuingDistributionPoint: { list: issuingDistributionPoint },
  certificatePolicies: { text: certificatePolicies }, policyConstraints: { list: policyConstraints }, policyMappings: { list: policyMappings },
  inhibitAnyPolicy: { text: (value) => der.integer(integerOf(value)) }, nameConstraints: { list: nameConstraints },
  noCheck: { text: () => der.null() }, proxyCertInfo: { text: proxyCertificateInformation }, tlsfeature: { list: tlsFeature },
  nsCertType: { list: flagList(NETSCAPE_CERTIFICATE_FLAGS) }, subjectSignTool: plainText(TAG.UTF8_STRING),
  ...Object.fromEntries(['nsBaseUrl', 'nsRevocationUrl', 'nsCaRevocationUrl', 'nsRenewalUrl', 'nsCaPolicyUrl', 'nsSslServerName', 'nsComment']
    .map((name) => [name, plainText(TAG.IA5_STRING)])),
};

const UNSETTABLE: ReadonlySet<string> = new Set([
  'crlNumber', 'deltaCRL', 'CRLReason', 'invalidityDate', 'holdInstructionCode', 'privateKeyUsagePeriod', 'Nonce', 'CrlID', 'acceptableResponses',
  'archiveCutoff', 'serviceLocator', 'ct_precert_scts', 'ct_precert_poison', 'ct_cert_scts', 'admissions',
]);

function configuredValue(name: string, value: string, construction: Construction): Uint8Array {
  const method = METHODS[name];
  if (method === undefined) {
    if (UNSETTABLE.has(name)) return refuseExtension(v3Error('extension setting not supported', 'do_ext_nconf', 'v3_conf', 124, `name=${name}`));
    return objectByText(name)?.shortName === name
      ? refuseExtension(v3Error('unknown extension', 'do_ext_nconf', 'v3_conf', 92)) : refuseExtension(v3Error('unknown extension name', 'do_ext_nconf', 'v3_conf', 88));
  }
  if ('text' in method) return method.text(value, construction);
  const invalid = v3Error('invalid extension string', 'do_ext_nconf', 'v3_conf', 102, `name=${name},section=${value}`);
  const items = value.startsWith('@') ? sectionItems(construction.config, value.slice(1)) ?? [] : withRefusal(() => parseValueList(value), invalid);
  return items.length === 0 ? refuseExtension(invalid) : method.list(items, construction);
}

function genericValue(name: string, kind: string, value: string, config: ConfigFile): { readonly oid: string; readonly value: Uint8Array } {
  const refusal = v3Error('extension value error', 'v3_generic_extension', 'v3_conf', 256, `value=${value}`);
  const oid = objectNamed(name, v3Error('extension name error', 'v3_generic_extension', 'v3_conf', 245, `name=${name}`));
  if (kind === 'DER') return { oid, value: withRefusal(() => hexadecimalBytes(value), refusal) };
  try { return { oid, value: generateAsn1(value, config) }; } catch (error) {
    if (error instanceof Asn1GenerationError) return refuseExtension(...error.queue, refusal);
    throw error;
  }
}

function extensionNode(written: string, raw: string, construction: Construction): ExtensionNode {
  const critical = raw.startsWith('critical,');
  const value = critical ? raw.slice('critical,'.length).trimStart() : raw;
  const [, kind, body] = /^(DER|ASN1):\s*(.*)$/s.exec(value) ?? [];
  if (kind !== undefined) return { critical, ...genericValue(written, kind, body, construction.config) };
  return { oid: objectByText(written)?.oid ?? written, critical, value: configuredValue(written, value, construction) };
}

export function buildExtensions(
  entries: readonly (readonly [string, string])[], config: ConfigFile, context: ExtensionContext, section = 'default', present: readonly ExtensionNode[] = [],
): ExtensionBuild {
  let nodes = present;
  for (const [name, raw] of entries) {
    try {
      const node = extensionNode(name, raw, { config, context, present: nodes });
      nodes = [...nodes.filter(({ oid }) => oid !== node.oid), node];
    } catch (error) {
      if (!(error instanceof ExtensionSyntaxError)) throw error;
      const value = raw.replace(/^critical,\s*/, '');
      const generic = /^(DER|ASN1):/.test(value);
      return {
        ok: false,
        queue: [...error.queue, ...(generic ? [] : [v3Error('error in extension', 'X509V3_EXT_nconf_int', 'v3_conf', 48, `section=${section}, name=${name}, value=${value}`)])],
      };
    }
  }
  return { ok: true, nodes };
}

const isDisabled = ({ value }: ExtensionNode): boolean => value.length <= 2;

export function withKeyIdentifiers(nodes: readonly ExtensionNode[], context: ExtensionContext): readonly ExtensionNode[] {
  if (nodes.length === 0) return nodes;
  const adapted = (current: readonly ExtensionNode[], oid: string, build: (present: readonly ExtensionNode[]) => Uint8Array, addsByDefault: boolean): readonly ExtensionNode[] => {
    const found = current.find((node) => node.oid === oid);
    if (found !== undefined) return isDisabled(found) ? current.filter((node) => node !== found) : current;
    return addsByDefault ? [...current, { oid, critical: false, value: build(current) }] : current;
  };
  const construction = (present: readonly ExtensionNode[]): Construction => ({ config: { sections: new Map() }, context, present });
  const identified = adapted(nodes, OID.subjectKeyIdentifier, (present) => subjectKeyIdentifier('hash', construction(present)), true);
  return adapted(identified, OID.authorityKeyIdentifier, (present) => authorityKeyIdentifier([{ name: 'keyid', value: null }, { name: 'issuer', value: null }], construction(present)),
    context.selfSigned !== true);
}

export function mergedExtensions(nodes: readonly ExtensionNode[], added: readonly ExtensionNode[]): readonly ExtensionNode[] {
  return [...nodes.filter(({ oid }) => !added.some((node) => node.oid === oid)), ...added];
}

export function typedExtensions(nodes: readonly ExtensionNode[]): CertificateExtensions | undefined {
  return nodes.length === 0 ? undefined : extensionsFromNodes(nodes);
}

export function nodesOf(extensions: CertificateExtensions | undefined): readonly ExtensionNode[] {
  return extensions === undefined ? [] : extensionNodeList(extensions);
}
