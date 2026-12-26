import { bytesToHex, bytesToUtf8, concatBytes, hexToBytes, utf8ToBytes } from '@/crypto/encoding';
import { sha1 } from '@/crypto/hash';
import { IPAddress, IPv6Address } from '@/network/core/types';
import { carriedEncoding, encodedPoint, explicitCurveParameters, NAMED_CURVE_ENCODING, pointFormOf, type EcEncoding } from './EcEncoding';
import { curveNamed, curveOfDomain, ecPointFromBytes, isGenerator, ecPublicToMaterial, materialToEcPublic, type NistCurve } from '@/crypto/ecc';
import { beToBig, publicKeyToMaterial, type RsaPublicKey } from '@/crypto/rsa';
import { dhPublicToMaterial, materialToDhPublic, type DhParameters } from '@/crypto/dh/keys';
import { dsaPublicToMaterial, materialToDsaPublic, type DsaDomain } from '@/crypto/dsa';
import type { PkiKeyAlgorithm, PkiPublicKey } from '../PkiKeyPair';
import {
  DIGESTS, digestByOid, OID_MGF1, OID_RSASSA_PSS, pssAlgorithmName, signatureScheme, signatureSchemeOfOid, type PssKey, type PssRestrictions, type SignatureDigest,
} from '../signatureAlgorithms';
import type { AdditionalExtension, X509Certificate, X509CertificateFields } from '../X509Certificate';
import { der, children, contextTag, DerError, expectTag, integerMagnitude, integerValue, oidValue, parseDer, timeValue, bitStringBytes, unsignedIntegerBytes, TAG, type DerNode } from './Asn1';
import { encodeName, decodeName } from './DistinguishedName';

export const OID = {
  rsaEncryption: '1.2.840.113549.1.1.1',
  sha256WithRSAEncryption: '1.2.840.113549.1.1.11',
  ecPublicKey: '1.2.840.10045.2.1',
  prime256v1: '1.2.840.10045.3.1.7',
  ecdsaWithSHA256: '1.2.840.10045.4.3.2',
  ed25519: '1.3.101.112',
  dsa: '1.2.840.10040.4.1',
  x25519: '1.3.101.110',
  dhKeyAgreement: '1.2.840.113549.1.3.1',
  dhPublicNumber: '1.2.840.10046.2.1',
  subjectKeyIdentifier: '2.5.29.14',
  keyUsage: '2.5.29.15',
  subjectAltName: '2.5.29.17',
  basicConstraints: '2.5.29.19',
  crlDistributionPoints: '2.5.29.31',
  authorityKeyIdentifier: '2.5.29.35',
  extKeyUsage: '2.5.29.37',
  authorityInfoAccess: '1.3.6.1.5.5.7.1.1',
  ocsp: '1.3.6.1.5.5.7.48.1',
  caIssuers: '1.3.6.1.5.5.7.48.2',
  extensionRequest: '1.2.840.113549.1.9.14',
  crlNumber: '2.5.29.20',
  deltaCrlIndicator: '2.5.29.27',
  sha1: '1.3.14.3.2.26',
  sha256: '2.16.840.1.101.3.4.2.1',
  ocspBasic: '1.3.6.1.5.5.7.48.1.1',
  ocspNonce: '1.3.6.1.5.5.7.48.1.2',
  reasonCode: '2.5.29.21',
} as const;

export const EXTENDED_KEY_USAGE_OIDS: Readonly<Record<string, string>> = {
  serverAuth: '1.3.6.1.5.5.7.3.1',
  clientAuth: '1.3.6.1.5.5.7.3.2',
  codeSigning: '1.3.6.1.5.5.7.3.3',
  emailProtection: '1.3.6.1.5.5.7.3.4',
  timeStamping: '1.3.6.1.5.5.7.3.8',
  OCSPSigning: '1.3.6.1.5.5.7.3.9',
  anyExtendedKeyUsage: '2.5.29.37.0',
};

const KEY_USAGE_ORDER = [
  'digitalSignature', 'nonRepudiation', 'keyEncipherment', 'dataEncipherment', 'keyAgreement',
  'keyCertSign', 'cRLSign', 'encipherOnly', 'decipherOnly',
] as const;

export const CURVE_OIDS: Readonly<Record<string, string>> = {
  nistp256: OID.prime256v1, nistp384: '1.3.132.0.34', nistp521: '1.3.132.0.35', secp256k1: '1.3.132.0.10', secp224r1: '1.3.132.0.33',
  prime192v1: '1.2.840.10045.3.1.1', brainpoolP256r1: '1.3.36.3.3.2.8.1.1.7', brainpoolP384r1: '1.3.36.3.3.2.8.1.1.11', brainpoolP512r1: '1.3.36.3.3.2.8.1.1.13',
};

export type Extensions = NonNullable<X509CertificateFields['extensions']>;
type SignatureAlgorithm = X509CertificateFields['signatureAlgorithm'];

export function canonicalSerial(text: string): string {
  const digits = text.replace(/^0x/i, '').replace(/^0+/, '').toLowerCase();
  if (digits.length < 16) return digits.padStart(16, '0');
  return digits.length % 2 === 1 ? `0${digits}` : digits;
}

export function sameSerial(a: string, b: string): boolean {
  return canonicalSerial(a) === canonicalSerial(b);
}

function serialInteger(text: string): Uint8Array {
  return unsignedIntegerBytes(hexToBytes(canonicalSerial(text)));
}

function pssParameters(digest: SignatureDigest, saltLength: number, maskDigest: SignatureDigest): Uint8Array {
  const hash = (name: SignatureDigest): Uint8Array => der.sequence(der.oid(DIGESTS[name].oid), der.null());
  return der.sequence(
    ...(digest === 'sha1' ? [] : [der.explicit(0, hash(digest))]),
    ...(maskDigest === 'sha1' ? [] : [der.explicit(1, der.sequence(der.oid(OID_MGF1), hash(maskDigest)))]),
    ...(saltLength === 20 ? [] : [der.explicit(2, der.integer(BigInt(saltLength)))]),
  );
}

export function algorithmIdentifier(algorithm: SignatureAlgorithm): Uint8Array {
  const scheme = signatureScheme(algorithm);
  if (scheme === null) throw new DerError(`unsupported signature algorithm ${algorithm}`);
  if (scheme.pss !== undefined) return der.sequence(der.oid(scheme.oid), pssParameters(scheme.digest!, scheme.pss.saltLength, scheme.pss.maskDigest));
  return der.sequence(der.oid(scheme.oid), ...(scheme.key === 'rsa' ? [der.null()] : []));
}

function pssParametersFrom(parameters: DerNode | undefined): PssRestrictions {
  const fields = parameters === undefined || parameters.tag !== TAG.SEQUENCE ? [] : children(parameters);
  const field = (number: number): DerNode | undefined => fields.find((node) => node.tag === contextTag(number, true));
  const hash = field(0);
  const salt = field(2);
  const mask = field(1);
  const digest = hash === undefined ? 'sha1' : digestByOid(oidValue(children(children(hash)[0])[0]));
  const maskDigest = mask === undefined ? 'sha1' : digestByOid(oidValue(children(children(children(mask)[0])[1])[0]));
  if (digest === null || maskDigest === null) throw new DerError('unsupported PSS digest');
  return { digest, maskDigest, saltLength: salt === undefined ? 20 : Number(integerValue(children(salt)[0])) };
}

function pssAlgorithm(parameters: DerNode | undefined): SignatureAlgorithm {
  const { digest, saltLength, maskDigest } = pssParametersFrom(parameters);
  return pssAlgorithmName(digest, saltLength, maskDigest);
}

export function rsaKeyAlgorithm(pss: PssKey | undefined): Uint8Array {
  if (pss === undefined) return der.sequence(der.oid(OID.rsaEncryption), der.null());
  const { restrictions } = pss;
  return der.sequence(
    der.oid(OID_RSASSA_PSS), ...(restrictions === null ? [] : [pssParameters(restrictions.digest, restrictions.saltLength, restrictions.maskDigest)]),
  );
}

export const isRsaIdentifier = (oid: string): boolean => oid === OID.rsaEncryption || oid === OID_RSASSA_PSS;

export function pssKeyFrom(algorithm: DerNode): { readonly pss?: PssKey } {
  const [identifier, parameters] = children(algorithm);
  if (oidValue(identifier) !== OID_RSASSA_PSS) return {};
  return { pss: { restrictions: parameters === undefined ? null : pssParametersFrom(parameters) } };
}

export function algorithmFrom(node: DerNode): SignatureAlgorithm {
  const [identifier, parameters] = children(node);
  const oid = oidValue(identifier);
  if (oid === OID_RSASSA_PSS) return pssAlgorithm(parameters);
  const scheme = signatureSchemeOfOid(oid);
  if (scheme === null) throw new DerError(`unsupported signature algorithm ${oid}`);
  return scheme.name;
}

export function curveIdentifier(curve: NistCurve, encoding: EcEncoding = NAMED_CURVE_ENCODING): Uint8Array {
  return encoding.explicit ? explicitCurveParameters(curve, encoding) : der.oid(CURVE_OIDS[curve.name]);
}

export interface CurveChoice { readonly curve: NistCurve; readonly encoding: EcEncoding }

function curveOfExplicitParameters(node: DerNode): CurveChoice {
  const [, field, equation, generator, order] = children(node);
  const number = (bytes: Uint8Array): bigint => BigInt(`0x${bytesToHex(bytes) || '0'}`);
  const [a, b, seed] = children(equation);
  const curve = curveOfDomain({ p: positiveValue(children(field)[1]), a: number(a.content), b: number(b.content), order: positiveValue(order) });
  const base = curve === undefined ? null : ecPointFromBytes(curve, generator.content);
  if (curve === undefined || base === null || !isGenerator(base)) throw new DerError('unsupported explicit curve');
  return { curve, encoding: { ...NAMED_CURVE_ENCODING, explicit: true, withSeed: seed !== undefined } };
}

export function curveOfIdentifier(node: DerNode): CurveChoice {
  if (node.tag === TAG.SEQUENCE) return curveOfExplicitParameters(node);
  const oid = oidValue(node);
  const name = Object.entries(CURVE_OIDS).find(([, known]) => known === oid)?.[0];
  const curve = name === undefined ? undefined : curveNamed(name);
  if (curve === undefined) throw new DerError(`unsupported curve ${oid}`);
  return { curve, encoding: NAMED_CURVE_ENCODING };
}

export function ecAlgorithm(curve: NistCurve, encoding?: EcEncoding): Uint8Array {
  return der.sequence(der.oid(OID.ecPublicKey), curveIdentifier(curve, encoding));
}

export function positiveInteger(value: bigint): Uint8Array {
  const hex = value.toString(16);
  return unsignedIntegerBytes(hexToBytes(hex.length % 2 === 1 ? `0${hex}` : hex));
}

export const positiveValue = (node: DerNode): bigint => BigInt(`0x${bytesToHex(integerMagnitude(expectTag(node, TAG.INTEGER, 'integer'))) || '0'}`);

export const encodeDsaDomain = ({ p, q, g }: DsaDomain): Uint8Array => der.sequence(positiveInteger(p), positiveInteger(q), positiveInteger(g));

export function dsaDomainFrom(node: DerNode | undefined): DsaDomain {
  if (node?.tag !== TAG.SEQUENCE) throw new DerError('DSA key without its parameters');
  const [p, q, g] = children(node).map(positiveValue);
  if (g === undefined) throw new DerError('incomplete DSA parameters');
  return { p, q, g };
}

export function encodeDhParameters({ prime, generator, subprime }: DhParameters): Uint8Array {
  return der.sequence(positiveInteger(prime), positiveInteger(generator), ...(subprime === undefined ? [] : [positiveInteger(subprime)]));
}

export function dhParametersFrom(node: DerNode | undefined, extended: boolean): DhParameters {
  const [prime, generator, subprime] = children(expectTag(node ?? parseDer(der.null()), TAG.SEQUENCE, 'DHParameter')).map(positiveValue);
  return { prime, generator, ...(extended ? { subprime } : {}) };
}

export function dhAlgorithm(parameters: DhParameters): Uint8Array {
  return der.sequence(der.oid(parameters.subprime === undefined ? OID.dhKeyAgreement : OID.dhPublicNumber), encodeDhParameters(parameters));
}

export const isDhIdentifier = (oid: string): boolean => oid === OID.dhKeyAgreement || oid === OID.dhPublicNumber;

export function dsaAlgorithm(domain: DsaDomain): Uint8Array {
  return der.sequence(der.oid(OID.dsa), encodeDsaDomain(domain));
}

export const encodeRsaPublicKey = ({ n, e }: RsaPublicKey): Uint8Array => der.sequence(positiveInteger(n), positiveInteger(e));

export function decodeRsaPublicKey(bytes: Uint8Array): RsaPublicKey {
  const fields = children(expectTag(parseDer(bytes), TAG.SEQUENCE, 'RSAPublicKey'));
  if (fields.length !== 2) throw new DerError('not an RSA public key');
  return { n: positiveValue(fields[0]), e: positiveValue(fields[1]) };
}

export function encodeSubjectPublicKeyInfo(key: PkiPublicKey): Uint8Array {
  const parts = key.material.split(':');
  if (parts[0] === 'rsa-pub' && parts.length >= 3) {
    const rsaKey = encodeRsaPublicKey({ n: beToBig(hexToBytes(parts[1])), e: BigInt(`0x${parts[2]}`) });
    return der.sequence(rsaKeyAlgorithm(key.pss), der.bitString(rsaKey));
  }
  const elliptic = parts[0] === 'ec-pub' ? materialToEcPublic(key.material) : null;
  if (elliptic !== null) return der.sequence(ecAlgorithm(elliptic.curve, key.encoding), der.bitString(encodedPoint(elliptic, key.encoding?.pointForm ?? 'uncompressed')));
  if (parts[0] === 'ed25519-pub') {
    return der.sequence(der.sequence(der.oid(OID.ed25519)), der.bitString(hexToBytes(parts[1])));
  }
  const discrete = parts[0] === 'dsa-pub' ? materialToDsaPublic(key.material) : null;
  if (discrete !== null) return der.sequence(dsaAlgorithm(discrete), der.bitString(positiveInteger(discrete.y)));
  const exchange = parts[0] === 'dh-pub' ? materialToDhPublic(key.material) : null;
  if (exchange !== null) return der.sequence(dhAlgorithm(exchange), der.bitString(positiveInteger(exchange.y)));
  if (parts[0] === 'x25519-pub') return der.sequence(der.sequence(der.oid(OID.x25519)), der.bitString(hexToBytes(parts[1])));
  throw new DerError('public key has no DER form');
}

export function decodeSubjectPublicKeyInfo(node: DerNode): PkiPublicKey {
  expectTag(node, TAG.SEQUENCE, 'SubjectPublicKeyInfo');
  const [algorithm, bits] = children(node);
  const oid = oidValue(children(algorithm)[0]);
  const body = bitStringBytes(bits).bytes;
  if (isRsaIdentifier(oid)) {
    return { algorithm: 'rsa', material: publicKeyToMaterial(decodeRsaPublicKey(body)), ...pssKeyFrom(algorithm) };
  }
  if (oid === OID.ecPublicKey) {
    const { curve, encoding } = curveOfIdentifier(children(algorithm)[1]);
    const elliptic = ecPointFromBytes(curve, body);
    if (elliptic === null) throw new DerError('invalid curve point');
    return { algorithm: 'ecdsa', material: ecPublicToMaterial(curve, elliptic.point), ...carriedEncoding({ ...encoding, pointForm: pointFormOf(body) }) };
  }
  if (oid === OID.ed25519) return { algorithm: 'ed25519', material: `ed25519-pub:${bytesToHex(body)}` };
  if (oid === OID.dsa) {
    const domain = dsaDomainFrom(children(algorithm)[1]);
    return { algorithm: 'dsa', material: dsaPublicToMaterial({ ...domain, y: positiveValue(parseDer(body)) }) };
  }
  if (isDhIdentifier(oid)) {
    const parameters = dhParametersFrom(children(algorithm)[1], oid === OID.dhPublicNumber);
    return { algorithm: 'dh', material: dhPublicToMaterial({ ...parameters, y: positiveValue(parseDer(body)) }) };
  }
  if (oid === OID.x25519) return { algorithm: 'x25519', material: `x25519-pub:${bytesToHex(body)}` };
  throw new DerError(`unsupported public key algorithm ${oid}`);
}

export function colonSeparatedHex(bytes: Uint8Array): string {
  return (bytesToHex(bytes).toUpperCase().match(/../g) ?? []).join(':');
}

export function subjectKeyIdentifierOf(key: PkiPublicKey): string {
  const spki = children(parseDer(encodeSubjectPublicKeyInfo(key)));
  return colonSeparatedHex(sha1(bitStringBytes(spki[1]).bytes));
}

export function keyIdentifierBytes(text: string): Uint8Array {
  const hex = text.replace(/:/g, '');
  if (!/^([0-9a-fA-F]{2})+$/.test(hex)) throw new DerError(`key identifier is not hexadecimal: ${text}`);
  return hexToBytes(hex);
}

export function addressBytes(text: string): Uint8Array | null {
  const v4 = IPAddress.tryParse(text);
  if (v4) return Uint8Array.from(v4.getOctets());
  const v6 = IPv6Address.tryParse(text);
  if (!v6) return null;
  const out: number[] = [];
  for (const hextet of v6.getHextets()) out.push(hextet >> 8, hextet & 0xff);
  return Uint8Array.from(out);
}

function ipText(bytes: Uint8Array): string {
  if (bytes.length === 4) return Array.from(bytes).join('.');
  const hextets: number[] = [];
  for (let i = 0; i < bytes.length; i += 2) hextets.push((bytes[i] << 8) | bytes[i + 1]);
  return new IPv6Address(hextets).toString();
}

function generalName(entry: string): Uint8Array {
  const prefixed = /^(DNS|IP|email|URI|dirName|RID|otherName|GN):(.*)$/s.exec(entry);
  if (prefixed) {
    const [, kind, value] = prefixed;
    if (kind === 'DNS') return der.implicit(2, utf8ToBytes(value));
    if (kind === 'email') return der.implicit(1, utf8ToBytes(value));
    if (kind === 'URI') return der.implicit(6, utf8ToBytes(value));
    if (kind === 'dirName') return der.explicit(4, encodeName(value));
    if (kind === 'RID') return der.implicit(8, parseDer(der.oid(value)).content);
    if (kind === 'otherName') return der.implicit(0, hexToBytes(value), true);
    if (kind === 'GN') return hexToBytes(value);
    const octets = addressBytes(value);
    if (!octets) throw new DerError(`invalid IP address ${value}`);
    return der.implicit(7, octets);
  }
  const octets = addressBytes(entry);
  return octets ? der.implicit(7, octets) : der.implicit(2, utf8ToBytes(entry));
}

function generalNameText(node: DerNode): string {
  const number = node.tag & 0x1f;
  if (number === 2) return `DNS:${bytesToUtf8(node.content)}`;
  if (number === 1) return `email:${bytesToUtf8(node.content)}`;
  if (number === 6) return `URI:${bytesToUtf8(node.content)}`;
  if (number === 7) return `IP:${ipText(node.content)}`;
  if (number === 4) return `dirName:${decodeName(children(node)[0])}`;
  if (number === 8) return `RID:${oidValue({ ...node, tag: TAG.OID })}`;
  if (number === 0) return `otherName:${bytesToHex(node.content)}`;
  return `GN:${bytesToHex(node.raw)}`;
}

function keyUsageBits(usage: readonly string[]): Uint8Array {
  let highest = -1;
  const flags = new Array<boolean>(KEY_USAGE_ORDER.length).fill(false);
  for (const name of usage) {
    const index = KEY_USAGE_ORDER.indexOf(name as typeof KEY_USAGE_ORDER[number]);
    if (index < 0) throw new DerError(`unknown key usage ${name}`);
    flags[index] = true;
    highest = Math.max(highest, index);
  }
  const length = Math.max(1, Math.ceil((highest + 1) / 8));
  const bytes = new Uint8Array(length);
  flags.forEach((set, index) => { if (set) bytes[index >> 3] |= 0x80 >> (index & 7); });
  const unused = highest < 0 ? 0 : length * 8 - (highest + 1);
  return der.bitString(bytes, unused);
}

export function keyUsageNames(node: DerNode): (typeof KEY_USAGE_ORDER[number])[] {
  const { bytes } = bitStringBytes(node);
  return KEY_USAGE_ORDER.filter((_, index) => (bytes[index >> 3] ?? 0) & (0x80 >> (index & 7)));
}

export function extension(oid: string, critical: boolean, value: Uint8Array): Uint8Array {
  return der.sequence(der.oid(oid), ...(critical ? [der.boolean(true)] : []), der.octetString(value));
}

const EXTENSION_ENCODERS: { readonly [K in Exclude<keyof Extensions, 'criticalExtensions' | 'additional' | 'order'>]-?: {
  readonly oid: string; readonly names: readonly string[]; readonly encode: (value: NonNullable<Extensions[K]>) => Uint8Array;
} } = {
  basicConstraints: {
    oid: OID.basicConstraints, names: ['basicConstraints'],
    encode: ({ cA, pathLenConstraint }) => der.sequence(
      ...(cA ? [der.boolean(true)] : []),
      ...(pathLenConstraint !== undefined ? [der.integer(BigInt(pathLenConstraint))] : []),
    ),
  },
  keyUsage: { oid: OID.keyUsage, names: ['keyUsage'], encode: keyUsageBits },
  extKeyUsage: {
    oid: OID.extKeyUsage, names: ['extendedKeyUsage', 'extKeyUsage'],
    encode: (usages) => der.sequence(...usages.map((name) => {
      const oid = EXTENDED_KEY_USAGE_OIDS[name] ?? (/^\d+(\.\d+)+$/.test(name) ? name : null);
      if (oid === null) throw new DerError(`unknown extended key usage ${name}`);
      return der.oid(oid);
    })),
  },
  subjectAltName: { oid: OID.subjectAltName, names: ['subjectAltName'], encode: (names) => der.sequence(...names.map(generalName)) },
  subjectKeyIdentifier: { oid: OID.subjectKeyIdentifier, names: ['subjectKeyIdentifier'], encode: (id) => der.octetString(keyIdentifierBytes(id)) },
  authorityKeyIdentifier: {
    oid: OID.authorityKeyIdentifier, names: ['authorityKeyIdentifier'],
    encode: ({ keyid, issuer, serial }) => der.sequence(
      ...(keyid !== undefined ? [der.implicit(0, keyIdentifierBytes(keyid))] : []),
      ...(issuer !== undefined ? [der.implicit(1, der.explicit(4, encodeName(issuer)), true)] : []),
      ...(serial !== undefined ? [der.implicit(2, parseDer(der.integer(BigInt(`0x${canonicalSerial(serial)}`))).content)] : []),
    ),
  },
  crlDistributionPoints: {
    oid: OID.crlDistributionPoints, names: ['crlDistributionPoints'],
    encode: (uris) => der.sequence(...uris.map((uri) => der.sequence(der.explicit(0, der.explicit(0, der.implicit(6, utf8ToBytes(uri))))))),
  },
  authorityInfoAccess: {
    oid: OID.authorityInfoAccess, names: ['authorityInfoAccess'],
    encode: (accesses) => der.sequence(...accesses.map((a) => der.sequence(
      der.oid(a.method === 'OCSP' ? OID.ocsp : OID.caIssuers), der.implicit(6, utf8ToBytes(a.uri)),
    ))),
  },
};

export interface ExtensionNode {
  readonly oid: string;
  readonly critical: boolean;
  readonly value: Uint8Array;
}

export function extensionNodeList(extensions: Extensions): ExtensionNode[] {
  const critical = new Set(extensions.criticalExtensions ?? []);
  const nodes: ExtensionNode[] = [];
  for (const [key, value] of Object.entries(extensions)) {
    const encoder = EXTENSION_ENCODERS[key as keyof typeof EXTENSION_ENCODERS] as
      { oid: string; names: readonly string[]; encode: (value: unknown) => Uint8Array } | undefined;
    if (encoder === undefined || value === undefined) continue;
    nodes.push({ oid: encoder.oid, critical: encoder.names.some((name) => critical.has(name)), value: encoder.encode(value) });
  }
  nodes.push(...(extensions.additional ?? []).map(({ oid, critical: isCritical, value }) => ({ oid, critical: isCritical, value: hexToBytes(value) })));
  const rank = (node: ExtensionNode): number => {
    const position = extensions.order?.indexOf(node.oid) ?? -1;
    return position < 0 ? Number.MAX_SAFE_INTEGER : position;
  };
  return extensions.order === undefined ? nodes : nodes.sort((left, right) => rank(left) - rank(right));
}

export function encodeExtensionNodes(nodes: readonly ExtensionNode[]): Uint8Array {
  return der.sequence(...nodes.map(({ oid, critical, value }) => extension(oid, critical, value)));
}

export function encodeExtensionSequence(extensions: Extensions): Uint8Array | null {
  const nodes = extensionNodeList(extensions);
  return nodes.length === 0 ? null : encodeExtensionNodes(nodes);
}

function encodeExtensions(extensions: Extensions): Uint8Array | null {
  const sequence = encodeExtensionSequence(extensions);
  return sequence === null ? null : der.explicit(3, sequence);
}

export function decodeExtensionSequence(sequence: DerNode): Extensions {
  return extensionsFromNodes(extensionNodes(sequence));
}

function simpleDistributionPoints(value: DerNode): string[] | null {
  const uris = children(value).map((point) => {
    const [name, ...others] = children(point);
    const full = name?.tag === contextTag(0, true) && others.length === 0 ? children(name)[0] : undefined;
    const names = full?.tag === contextTag(0, true) ? children(full) : [];
    return names.length === 1 && names[0].tag === contextTag(6, false) ? bytesToUtf8(names[0].content) : null;
  });
  return uris.includes(null) ? null : uris as string[];
}

function simpleInformationAccess(value: DerNode): NonNullable<Extensions['authorityInfoAccess']> | null {
  const accesses = children(value).map((access) => {
    const [method, location] = children(access);
    const kind = oidValue(method) === OID.ocsp ? 'OCSP' as const : oidValue(method) === OID.caIssuers ? 'caIssuers' as const : null;
    return kind === null || location.tag !== contextTag(6, false) ? null : { method: kind, uri: bytesToUtf8(location.content) };
  });
  return accesses.includes(null) ? null : accesses as { method: 'OCSP' | 'caIssuers'; uri: string }[];
}

const TYPED_EXTENSIONS: ReadonlySet<string> = new Set(Object.values(EXTENSION_ENCODERS).map(({ oid }) => oid));

export function extensionsFromNodes(nodes: readonly ExtensionNode[]): Extensions {
  const result: { -readonly [K in keyof Extensions]: Extensions[K] } = {};
  const critical: string[] = [];
  const additional: AdditionalExtension[] = [];
  for (const { oid, critical: isCritical, value: content } of nodes) {
    const keep = (): void => { additional.push({ oid, critical: isCritical, value: bytesToHex(content) }); };
    if (!TYPED_EXTENSIONS.has(oid)) { keep(); continue; }
    const value = parseDer(content);
    const mark = (name: string): void => { if (isCritical) critical.push(name); };
    switch (oid) {
      case OID.basicConstraints: {
        let cA = false;
        let pathLenConstraint: number | undefined;
        for (const field of children(value)) {
          if (field.tag === TAG.BOOLEAN) cA = field.content[0] !== 0;
          else pathLenConstraint = Number(integerValue(field));
        }
        result.basicConstraints = pathLenConstraint === undefined ? { cA } : { cA, pathLenConstraint };
        mark('basicConstraints');
        break;
      }
      case OID.keyUsage: {
        result.keyUsage = keyUsageNames(value);
        mark('keyUsage');
        break;
      }
      case OID.extKeyUsage: {
        result.extKeyUsage = children(value).map((node) => extendedKeyUsageName(oidValue(node)));
        mark('extendedKeyUsage');
        break;
      }
      case OID.subjectAltName:
        result.subjectAltName = children(value).map(generalNameText);
        mark('subjectAltName');
        break;
      case OID.subjectKeyIdentifier:
        result.subjectKeyIdentifier = colonSeparatedHex(value.content);
        mark('subjectKeyIdentifier');
        break;
      case OID.authorityKeyIdentifier: {
        const akid: { keyid?: string; issuer?: string; serial?: string } = {};
        for (const field of children(value)) {
          const number = field.tag & 0x1f;
          if (number === 0) akid.keyid = colonSeparatedHex(field.content);
          else if (number === 1) akid.issuer = decodeName(children(children(field)[0])[0]);
          else if (number === 2) akid.serial = bytesToHex(field.content);
        }
        result.authorityKeyIdentifier = akid;
        mark('authorityKeyIdentifier');
        break;
      }
      case OID.crlDistributionPoints: {
        const points = simpleDistributionPoints(value);
        if (points === null) { keep(); break; }
        result.crlDistributionPoints = points;
        mark('crlDistributionPoints');
        break;
      }
      case OID.authorityInfoAccess: {
        const accesses = simpleInformationAccess(value);
        if (accesses === null) { keep(); break; }
        result.authorityInfoAccess = accesses;
        mark('authorityInfoAccess');
        break;
      }
      default:
        break;
    }
  }
  if (critical.length > 0) result.criticalExtensions = critical;
  if (additional.length > 0) {
    result.additional = additional;
    result.order = nodes.map(({ oid }) => oid);
  }
  return result;
}

export function extensionNodes(sequence: DerNode): ExtensionNode[] {
  return children(sequence).map((entry) => {
    const parts = children(entry);
    return { oid: oidValue(parts[0]), critical: parts.length === 3 && parts[1].content[0] !== 0, value: parts[parts.length - 1].content };
  });
}

export function certificateExtensionNodes(cert: X509CertificateFields): ExtensionNode[] {
  const wrapper = tbsFieldNodes(cert).find((field) => field.tag === contextTag(3, true));
  return wrapper === undefined ? [] : extensionNodes(children(wrapper)[0]);
}

export function certificateVersion(cert: X509CertificateFields): number {
  const first = children(parseDer(tbsBytesOf(cert)))[0];
  return first.tag === contextTag(0, true) ? Number(integerValue(children(first)[0])) + 1 : 1;
}

export function extendedKeyUsageName(oid: string): string {
  return Object.entries(EXTENDED_KEY_USAGE_OIDS).find(([, known]) => known === oid)?.[0] ?? oid;
}

function decodeExtensions(wrapper: DerNode): Extensions {
  return decodeExtensionSequence(children(wrapper)[0]);
}

export function encodeTbsCertificate(fields: X509CertificateFields): Uint8Array {
  const extensions = fields.extensions ? encodeExtensions(fields.extensions) : null;
  return der.sequence(
    ...(fields.extensions === undefined ? [] : [der.explicit(0, der.integer(2n))]),
    serialInteger(fields.serialNumber),
    algorithmIdentifier(fields.signatureAlgorithm),
    encodeName(fields.issuer),
    der.sequence(der.time(fields.notBefore), der.time(fields.notAfter)),
    encodeName(fields.subject),
    encodeSubjectPublicKeyInfo(fields.publicKey),
    ...(extensions ? [extensions] : []),
  );
}

const isPairSignature = (key: PkiKeyAlgorithm | undefined): key is 'ecdsa' | 'dsa' => key === 'ecdsa' || key === 'dsa';

export function signatureToDer(algorithm: SignatureAlgorithm, signature: string): Uint8Array {
  if (signature === '') return new Uint8Array(0);
  const colon = signature.indexOf(':');
  const body = hexToBytes(signature.slice(colon + 1));
  if (!isPairSignature(signatureScheme(algorithm)?.key)) return body;
  const half = body.length / 2;
  return der.sequence(unsignedIntegerBytes(body.slice(0, half)), unsignedIntegerBytes(body.slice(half)));
}

export function signatureFromDer(algorithm: SignatureAlgorithm, bytes: Uint8Array): string {
  const key = signatureScheme(algorithm)?.key;
  if (key === 'ed25519') return `ed25519:${bytesToHex(bytes)}`;
  if (!isPairSignature(key)) return `rsa:${bytesToHex(bytes)}`;
  const [r, s] = children(parseDer(bytes)).map(integerMagnitude);
  const width = Math.max(key === 'ecdsa' ? SHORTEST_ECDSA_HALF : 0, r.length, s.length);
  const pad = (value: Uint8Array): Uint8Array => concatBytes([new Uint8Array(width - value.length), value]);
  return `${key}:${bytesToHex(pad(r))}${bytesToHex(pad(s))}`;
}

const SHORTEST_ECDSA_HALF = 32;

const RECEIVED_TBS = new WeakMap<object, Uint8Array>();

export function tbsBytesOf(cert: X509CertificateFields): Uint8Array {
  return RECEIVED_TBS.get(cert) ?? encodeTbsCertificate(cert);
}

function tbsFieldNodes(cert: X509CertificateFields): DerNode[] {
  const fields = children(parseDer(tbsBytesOf(cert)));
  return fields[0].tag === contextTag(0, true) ? fields.slice(1) : fields;
}

export function issuerNameDerOf(cert: X509CertificateFields): Uint8Array {
  return tbsFieldNodes(cert)[2].raw;
}

export function subjectNameDerOf(cert: X509CertificateFields): Uint8Array {
  return tbsFieldNodes(cert)[4].raw;
}

export function subjectPublicKeyBitsOf(key: PkiPublicKey): Uint8Array {
  return bitStringBytes(children(parseDer(encodeSubjectPublicKeyInfo(key)))[1]).bytes;
}

export function encodeCertificate(cert: X509Certificate): Uint8Array {
  return der.sequence(
    tbsBytesOf(cert),
    algorithmIdentifier(cert.signatureAlgorithm),
    der.bitString(signatureToDer(cert.signatureAlgorithm, cert.signature)),
  );
}

export function decodeCertificate(bytes: Uint8Array): X509Certificate {
  const outer = expectTag(parseDer(bytes), TAG.SEQUENCE, 'Certificate');
  const [tbs, , signatureNode] = children(outer);
  const fields = children(tbs);
  let index = 0;
  if (fields[0].tag === contextTag(0, true)) index++;
  const serial = fields[index++];
  const algorithm = algorithmFrom(fields[index++]);
  const issuer = decodeName(fields[index++]);
  const [notBefore, notAfter] = children(fields[index++]);
  const subject = decodeName(fields[index++]);
  const publicKey = decodeSubjectPublicKeyInfo(fields[index++]);
  const wrapper = fields.slice(index).find((field) => field.tag === contextTag(3, true));
  const extensions = wrapper ? decodeExtensions(wrapper) : undefined;
  const decoded: X509Certificate = {
    version: 3,
    serialNumber: canonicalSerial(bytesToHex(integerMagnitude(serial))),
    subject,
    issuer,
    notBefore: timeValue(notBefore),
    notAfter: timeValue(notAfter),
    publicKey,
    signatureAlgorithm: algorithm,
    ...(extensions && Object.keys(extensions).length > 0 ? { extensions } : {}),
    signature: signatureFromDer(algorithm, bitStringBytes(signatureNode).bytes),
  };
  RECEIVED_TBS.set(decoded, tbs.raw);
  return decoded;
}

