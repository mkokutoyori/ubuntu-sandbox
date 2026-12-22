import { subjectKeyIdentifierOf, EXTENDED_KEY_USAGE_OIDS } from '@/network/pki/der/X509Der';
import type { X509Certificate, X509CertificateFields } from '@/network/pki/X509Certificate';
import { IPAddress, IPv6Address } from '@/network/core/types';
import type { QueuedError } from './OpenSslErrorQueue';

export type CertificateExtensions = NonNullable<X509CertificateFields['extensions']>;

export interface ConfigFile {
  readonly sections: ReadonlyMap<string, readonly (readonly [string, string])[]>;
}

function configValue(raw: string): string {
  let value = '';
  let quote: string | null = null;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '\\' && i + 1 < raw.length) value += raw[++i];
    else if (quote !== null) { if (ch === quote) quote = null; else value += ch; }
    else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '#') break;
    else value += ch;
  }
  return value.trim();
}

function expandVariables(value: string, sections: ReadonlyMap<string, readonly (readonly [string, string])[]>, current: string): string {
  const lookup = (section: string, name: string): string | undefined => sections.get(section)?.filter(([key]) => key === name).pop()?.[1];
  return value.replace(/\$(?:\{([^}]+)\}|\(([^)]+)\)|((?:\w+::)?\w+))/g, (written, braced?: string, bracketed?: string, bare?: string) => {
    const reference = braced ?? bracketed ?? bare ?? '';
    const [section, name] = reference.includes('::') ? reference.split('::') : [null, reference];
    return (section === null ? lookup(current, name) ?? lookup('default', name) : lookup(section, name)) ?? written;
  });
}

export function parseOpensslConfig(text: string): ConfigFile {
  const sections = new Map<string, [string, string][]>();
  let current = 'default';
  sections.set(current, []);
  for (const raw of text.replace(/\\\r?\n/g, '').split('\n')) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const header = /^\[\s*([^\]]+?)\s*\]/.exec(line);
    if (header) {
      current = header[1];
      if (!sections.has(current)) sections.set(current, []);
      continue;
    }
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    sections.get(current)!.push([line.slice(0, eq).trim(), expandVariables(configValue(line.slice(eq + 1)), sections, current)]);
  }
  return { sections };
}

export function configString(config: ConfigFile, section: string, name: string): string | undefined {
  const inSection = (key: string): string | undefined => config.sections.get(key)?.filter(([entry]) => entry === name).pop()?.[1];
  return inSection(section) ?? inSection('default');
}

export interface ListItem {
  readonly name: string;
  readonly value: string | null;
}

type ListOutcome = { readonly ok: true; readonly items: ListItem[] } | { readonly ok: false; readonly error: QueuedError };

export function v3Error(reasonCode: number, routine: string, reason: string, file: string, line: number, data?: string): QueuedError {
  return {
    code: 0x11000000 + reasonCode, library: 'X509 V3 routines', routine, reason, file: `../crypto/x509/${file}`, line,
    ...(data === undefined ? {} : { data }),
  };
}

function parseValueList(line: string): ListOutcome {
  const items: ListItem[] = [];
  const emptyName = (at: number): ListOutcome => ({ ok: false, error: v3Error(0x6c, 'X509V3_parse_list', 'invalid empty name', 'v3_utl.c', at) });
  const nullValue = (at: number): ListOutcome => ({ ok: false, error: v3Error(0x6d, 'X509V3_parse_list', 'invalid null value', 'v3_utl.c', at) });
  let name: string | null = null;
  let start = 0;
  for (let i = 0; i < line.length; i++) {
    const piece = (): string => line.slice(start, i).trim();
    if (name === null && line[i] === ':') {
      name = piece();
      if (name === '') return emptyName(340);
      start = i + 1;
    } else if (line[i] === ',') {
      const text = piece();
      if (text === '') return name === null ? emptyName(349) : nullValue(362);
      items.push(name === null ? { name: text, value: null } : { name, value: text });
      name = null;
      start = i + 1;
    }
  }
  const last = line.slice(start).trim();
  if (last === '') return name === null ? emptyName(383) : nullValue(376);
  items.push(name === null ? { name: last, value: null } : { name, value: last });
  return { ok: true, items };
}

const KEY_USAGE_BITS: readonly { readonly short: string; readonly long: string }[] = [
  { short: 'digitalSignature', long: 'Digital Signature' },
  { short: 'nonRepudiation', long: 'Non Repudiation' },
  { short: 'keyEncipherment', long: 'Key Encipherment' },
  { short: 'dataEncipherment', long: 'Data Encipherment' },
  { short: 'keyAgreement', long: 'Key Agreement' },
  { short: 'keyCertSign', long: 'Certificate Sign' },
  { short: 'cRLSign', long: 'CRL Sign' },
  { short: 'encipherOnly', long: 'Encipher Only' },
  { short: 'decipherOnly', long: 'Decipher Only' },
];

const EXTENDED_KEY_USAGE_LONG_NAMES: Readonly<Record<string, string>> = {
  serverAuth: 'TLS Web Server Authentication',
  clientAuth: 'TLS Web Client Authentication',
  codeSigning: 'Code Signing',
  emailProtection: 'E-mail Protection',
  timeStamping: 'Time Stamping',
  OCSPSigning: 'OCSP Signing',
  anyExtendedKeyUsage: 'Any Extended Key Usage',
};

const EXTENDED_KEY_USAGE = Object.keys(EXTENDED_KEY_USAGE_LONG_NAMES).map((short) => ({
  short, long: EXTENDED_KEY_USAGE_LONG_NAMES[short], oid: EXTENDED_KEY_USAGE_OIDS[short],
}));

export interface ExtensionContext {
  readonly publicKey: { readonly material: string };
  readonly issuer?: X509Certificate;
  readonly selfSigned?: boolean;
  readonly checkOnly?: boolean;
}

export type ExtensionBuild =
  | { readonly ok: true; readonly extensions: CertificateExtensions }
  | { readonly ok: false; readonly queue: readonly QueuedError[]; readonly unimplemented?: string };

type MutableExtensions = { -readonly [K in keyof CertificateExtensions]: CertificateExtensions[K] };

const KNOWN_EXTENSIONS: ReadonlySet<string> = new Set([
  'nsCertType', 'nsBaseUrl', 'nsRevocationUrl', 'nsCaRevocationUrl', 'nsRenewalUrl', 'nsCaPolicyUrl', 'nsSslServerName', 'nsComment',
  'issuerAltName', 'certificatePolicies', 'policyConstraints', 'policyMappings', 'inhibitAnyPolicy', 'nameConstraints', 'issuingDistributionPoint',
  'subjectInfoAccess', 'noCheck', 'proxyCertInfo', 'tlsfeature', 'crlNumber', 'freshestCRL',
]);

const UNKNOWN_OBJECT_NAME: QueuedError = {
  code: 0x04000067, library: 'object identifier routines', routine: 'OBJ_txt2obj', reason: 'unknown object name',
  file: '../crypto/objects/obj_dat.c', line: 376,
};

function keyIdentifier(publicKeyMaterial: string): string {
  return subjectKeyIdentifierOf({ algorithm: publicKeyMaterial.startsWith('ec-') ? 'ecdsa' : 'rsa', material: publicKeyMaterial });
}

function stripCritical(value: string): { critical: boolean; rest: string } {
  const match = /^critical,\s*/.exec(value);
  return match ? { critical: true, rest: value.slice(match[0].length) } : { critical: false, rest: value };
}

type Refused = { readonly refused: readonly QueuedError[] };
const refuse = (...refused: readonly QueuedError[]): Refused => ({ refused });

function generalNames(items: readonly ListItem[]): string[] | Refused {
  const names: string[] = [];
  for (const { name: written, value } of items) {
    if (value === null) return refuse(v3Error(0x7c, 'v2i_GENERAL_NAME_ex', 'missing value', 'v3_san.c', 611));
    const name = written.replace(/\.[^.]*$/, '');
    switch (name.toLowerCase()) {
      case 'dns': names.push(`DNS:${value}`); break;
      case 'ip':
        if (IPAddress.tryParse(value) === null && IPv6Address.tryParse(value) === null) {
          return refuse(v3Error(0x76, 'a2i_GENERAL_NAME', 'bad ip address', 'v3_san.c', 556, `value=${value}`));
        }
        names.push(`IP:${value}`);
        break;
      case 'email': names.push(`email:${value}`); break;
      case 'uri': names.push(`URI:${value}`); break;
      default: return refuse(v3Error(0x75, 'v2i_GENERAL_NAME_ex', 'unsupported option', 'v3_san.c', 630, `name=${written}`));
    }
  }
  return names;
}

type ExtensionValue = Partial<MutableExtensions> | Refused;

function booleanOf(item: ListItem): boolean | Refused {
  if (item.value !== null && /^(TRUE|true|Y|y|YES|yes)$/.test(item.value)) return true;
  if (item.value !== null && /^(FALSE|false|N|n|NO|no)$/.test(item.value)) return false;
  return refuse(v3Error(0x68, 'X509V3_get_value_bool', 'invalid boolean string', 'v3_utl.c', 289, `name=${item.name}, value=${item.value ?? '<NULL>'}`));
}

function basicConstraints(items: readonly ListItem[]): ExtensionValue {
  let cA = false;
  let pathLenConstraint: number | undefined;
  for (const item of items) {
    const data = `name=${item.name}, value=${item.value ?? '<NULL>'}`;
    if (item.name === 'CA') {
      const flag = booleanOf(item);
      if (typeof flag !== 'boolean') return flag;
      cA = flag;
    } else if (item.name === 'pathlen') {
      if (item.value === null || !/^\d+$/.test(item.value)) return refuse(v3Error(0x64, 's2i_ASN1_INTEGER', 'bn dec2bn error', 'v3_utl.c', 231, data));
      pathLenConstraint = Number(item.value);
    } else {
      return refuse(v3Error(0x6a, 'v2i_BASIC_CONSTRAINTS', 'invalid name', 'v3_bcons.c', 76, data));
    }
  }
  return { basicConstraints: pathLenConstraint === undefined ? { cA } : { cA, pathLenConstraint } };
}

function keyUsage(items: readonly ListItem[]): ExtensionValue {
  const usage: NonNullable<CertificateExtensions['keyUsage']>[number][] = [];
  for (const { name } of items) {
    const bit = KEY_USAGE_BITS.find((known) => known.short === name || known.long === name);
    if (!bit) return refuse(v3Error(0x6f, 'v2i_ASN1_BIT_STRING', 'unknown bit string argument', 'v3_bitst.c', 84, name));
    usage.push(bit.short as NonNullable<CertificateExtensions['keyUsage']>[number]);
  }
  return { keyUsage: usage };
}

function extendedKeyUsage(items: readonly ListItem[]): ExtensionValue {
  const usage: string[] = [];
  for (const item of items) {
    const name = item.value ?? item.name;
    const known = EXTENDED_KEY_USAGE.find((entry) => entry.short === name || entry.long === name || entry.oid === name);
    if (known) usage.push(known.short);
    else if (/^\d+(\.\d+)+$/.test(name)) usage.push(name);
    else return refuse(UNKNOWN_OBJECT_NAME, v3Error(0x6e, 'v2i_EXTENDED_KEY_USAGE', 'invalid object identifier', 'v3_extku.c', 95, name));
  }
  return { extKeyUsage: usage };
}

function informationAccess(items: readonly ListItem[]): ExtensionValue {
  const access: { method: 'OCSP' | 'caIssuers'; uri: string }[] = [];
  for (const { name, value } of items) {
    const [method, kind] = name.split(';');
    if (kind === undefined) return refuse(v3Error(0x8f, 'v2i_AUTHORITY_INFO_ACCESS', 'invalid syntax', 'v3_info.c', 126));
    if (method !== 'OCSP' && method !== 'caIssuers') {
      return refuse(UNKNOWN_OBJECT_NAME, v3Error(0x77, 'v2i_AUTHORITY_INFO_ACCESS', 'bad object', 'v3_info.c', 139, `value=${method}`));
    }
    const target = generalNames([{ name: kind, value }]);
    if ('refused' in target) return target;
    access.push({ method, uri: target[0].replace(/^URI:/, '') });
  }
  return { authorityInfoAccess: access };
}

function authorityKeyIdentifier(items: readonly ListItem[], context: ExtensionContext): ExtensionValue {
  if (items.length === 1 && items[0].name === 'none') return {};
  const wanted = { keyid: 0, issuer: 0 };
  for (const { name, value } of items) {
    if (name !== 'keyid' && name !== 'issuer') return refuse(v3Error(0x78, 'v2i_AUTHORITY_KEYID', 'unknown option', 'v3_akid.c', 131, `name=${name}`));
    wanted[name] = value === 'always' ? 2 : 1;
  }
  if (context.checkOnly) return {};
  const { issuer } = context;
  if (issuer === undefined) return refuse(v3Error(0x79, 'v2i_AUTHORITY_KEYID', 'no issuer certificate', 'v3_akid.c', 145));
  const selfSigned = context.selfSigned === true;
  const akid: { keyid?: string; issuer?: string; serial?: string } = {};
  if (wanted.keyid === 2 || (wanted.keyid === 1 && !selfSigned)) {
    akid.keyid = issuer.extensions?.subjectKeyIdentifier ?? (selfSigned ? keyIdentifier(issuer.publicKey.material) : undefined);
    if (akid.keyid === undefined && wanted.keyid === 2) return refuse(v3Error(0x7b, 'v2i_AUTHORITY_KEYID', 'unable to get issuer keyid', 'v3_akid.c', 177));
  }
  if (wanted.issuer === 2 || (wanted.issuer === 1 && !selfSigned && akid.keyid === undefined)) {
    akid.issuer = issuer.issuer;
    akid.serial = issuer.serialNumber;
  }
  if (akid.keyid === undefined && akid.issuer === undefined) return {};
  return { authorityKeyIdentifier: { ...(akid.keyid === undefined ? {} : { keyid: akid.keyid }), ...(akid.issuer === undefined ? {} : { issuer: akid.issuer, serial: akid.serial }) } };
}

function extensionKeyIdentifier(value: string, context: ExtensionContext): ExtensionValue {
  if (value === 'hash') return context.checkOnly ? {} : { subjectKeyIdentifier: keyIdentifier(context.publicKey.material) };
  const digits = value.replace(/:/g, '');
  const refusedHex = (code: number, routine: string, reason: string, line: number): Refused => refuse({
    code: 0x07800000 + code, library: 'common libcrypto routines', routine, reason, file: '../crypto/o_str.c', line,
  });
  if (value === '') return refusedHex(0x79, 'ossl_hexstr2buf_sep', 'hex string too short', 192);
  if (/[^0-9a-fA-F]/.test(digits)) return refusedHex(0x66, 'hexstr2buf_sep', 'illegal hex digit', 157);
  if (digits.length % 2 === 1) return refusedHex(0x67, 'hexstr2buf_sep', 'odd number of digits', 151);
  return { subjectKeyIdentifier: digits.toLowerCase() };
}

function listOf(name: string, value: string, config: ConfigFile): readonly ListItem[] | Refused {
  const invalid = v3Error(0x69, 'do_ext_nconf', 'invalid extension string', 'v3_conf.c', 102, `name=${name},section=${value}`);
  if (value.startsWith('@')) {
    const items = (config.sections.get(value.slice(1)) ?? []).map(([key, entry]) => ({ name: key, value: entry }));
    return items.length === 0 ? refuse(invalid) : items;
  }
  const parsed = parseValueList(value);
  return parsed.ok === false ? refuse(parsed.error, invalid) : parsed.items;
}

const LIST_EXTENSIONS: Readonly<Record<string, (items: readonly ListItem[], context: ExtensionContext) => ExtensionValue>> = {
  basicConstraints, keyUsage, extendedKeyUsage, authorityInfoAccess: informationAccess, authorityKeyIdentifier,
  subjectAltName: (items) => {
    const names = generalNames(items);
    return 'refused' in names ? names : { subjectAltName: names };
  },
  crlDistributionPoints: (items) => {
    if (items.some((item) => item.value === null)) return refuse();
    const names = generalNames(items);
    return 'refused' in names ? names : { crlDistributionPoints: names.map((name) => name.replace(/^URI:/, '')) };
  },
};

export function buildExtensions(
  entries: readonly (readonly [string, string])[], config: ConfigFile, context: ExtensionContext, section = 'default',
): ExtensionBuild {
  const extensions: MutableExtensions = {};
  const critical: string[] = [];
  for (const [written, rawValue] of entries) {
    const name = written;
    const { critical: isCritical, rest } = stripCritical(rawValue);
    const refusal = (queue: readonly QueuedError[]): ExtensionBuild => ({
      ok: false,
      queue: [...queue, v3Error(0x80, 'X509V3_EXT_nconf_int', 'error in extension', 'v3_conf.c', 48, `section=${section}, name=${written}, value=${rest}`)],
    });
    const list = LIST_EXTENSIONS[name];
    if (list === undefined && name !== 'subjectKeyIdentifier') {
      return KNOWN_EXTENSIONS.has(name)
        ? { ok: false, queue: [], unimplemented: `extension ${name}` }
        : refusal([v3Error(0x82, 'do_ext_nconf', 'unknown extension name', 'v3_conf.c', 88)]);
    }
    let value: ExtensionValue;
    if (list === undefined) value = extensionKeyIdentifier(rest, context);
    else {
      const items = listOf(name, rest, config);
      value = 'refused' in items ? items : list(items, context);
    }
    if ('refused' in value) return refusal(value.refused);
    for (const key of Object.keys(value) as (keyof MutableExtensions)[]) delete extensions[key];
    Object.assign(extensions, value);
    if (isCritical) critical.push(name);
  }
  if (critical.length > 0) extensions.criticalExtensions = critical;
  return { ok: true, extensions };
}

export function withKeyIdentifiers(extensions: CertificateExtensions, context: ExtensionContext): CertificateExtensions {
  if (Object.keys(extensions).length === 0) return extensions;
  const identified: MutableExtensions = { ...extensions };
  identified.subjectKeyIdentifier ??= keyIdentifier(context.publicKey.material);
  if (identified.authorityKeyIdentifier === undefined && context.selfSigned !== true) {
    const authority = authorityKeyIdentifier([{ name: 'keyid', value: null }, { name: 'issuer', value: null }], context);
    if (!('refused' in authority)) Object.assign(identified, authority);
  }
  return identified;
}
