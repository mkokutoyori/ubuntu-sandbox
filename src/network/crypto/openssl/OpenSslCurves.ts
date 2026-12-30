import { bytesToFileText } from '@/crypto/encoding';
import { curveGenerator, curveNamed, type NistCurve } from '@/crypto/ecc';
import { der } from '@/network/pki/der/Asn1';
import { objectByIdentifier, objectByText } from '@/network/pki/der/objectIdentifiers';
import { curveSeed, encodedPoint, explicitCurveParameters, NAMED_CURVE_ENCODING, type EcEncoding } from '@/network/pki/der/EcEncoding';
import { armourDer } from '@/network/pki/pem';
import { bytesSection, labeledBignumLines } from './OpenSslText';

interface BuiltinCurve { readonly name: string; readonly comment: string }

const BUILTIN_CURVES: readonly BuiltinCurve[] = `
secp112r1|SECG/WTLS curve over a 112 bit prime field
secp112r2|SECG curve over a 112 bit prime field
secp128r1|SECG curve over a 128 bit prime field
secp128r2|SECG curve over a 128 bit prime field
secp160k1|SECG curve over a 160 bit prime field
secp160r1|SECG curve over a 160 bit prime field
secp160r2|SECG/WTLS curve over a 160 bit prime field
secp192k1|SECG curve over a 192 bit prime field
secp224k1|SECG curve over a 224 bit prime field
secp224r1|NIST/SECG curve over a 224 bit prime field
secp256k1|SECG curve over a 256 bit prime field
secp384r1|NIST/SECG curve over a 384 bit prime field
secp521r1|NIST/SECG curve over a 521 bit prime field
prime192v1|NIST/X9.62/SECG curve over a 192 bit prime field
prime192v2|X9.62 curve over a 192 bit prime field
prime192v3|X9.62 curve over a 192 bit prime field
prime239v1|X9.62 curve over a 239 bit prime field
prime239v2|X9.62 curve over a 239 bit prime field
prime239v3|X9.62 curve over a 239 bit prime field
prime256v1|X9.62/SECG curve over a 256 bit prime field
sect113r1|SECG curve over a 113 bit binary field
sect113r2|SECG curve over a 113 bit binary field
sect131r1|SECG/WTLS curve over a 131 bit binary field
sect131r2|SECG curve over a 131 bit binary field
sect163k1|NIST/SECG/WTLS curve over a 163 bit binary field
sect163r1|SECG curve over a 163 bit binary field
sect163r2|NIST/SECG curve over a 163 bit binary field
sect193r1|SECG curve over a 193 bit binary field
sect193r2|SECG curve over a 193 bit binary field
sect233k1|NIST/SECG/WTLS curve over a 233 bit binary field
sect233r1|NIST/SECG/WTLS curve over a 233 bit binary field
sect239k1|SECG curve over a 239 bit binary field
sect283k1|NIST/SECG curve over a 283 bit binary field
sect283r1|NIST/SECG curve over a 283 bit binary field
sect409k1|NIST/SECG curve over a 409 bit binary field
sect409r1|NIST/SECG curve over a 409 bit binary field
sect571k1|NIST/SECG curve over a 571 bit binary field
sect571r1|NIST/SECG curve over a 571 bit binary field
c2pnb163v1|X9.62 curve over a 163 bit binary field
c2pnb163v2|X9.62 curve over a 163 bit binary field
c2pnb163v3|X9.62 curve over a 163 bit binary field
c2pnb176v1|X9.62 curve over a 176 bit binary field
c2tnb191v1|X9.62 curve over a 191 bit binary field
c2tnb191v2|X9.62 curve over a 191 bit binary field
c2tnb191v3|X9.62 curve over a 191 bit binary field
c2pnb208w1|X9.62 curve over a 208 bit binary field
c2tnb239v1|X9.62 curve over a 239 bit binary field
c2tnb239v2|X9.62 curve over a 239 bit binary field
c2tnb239v3|X9.62 curve over a 239 bit binary field
c2pnb272w1|X9.62 curve over a 272 bit binary field
c2pnb304w1|X9.62 curve over a 304 bit binary field
c2tnb359v1|X9.62 curve over a 359 bit binary field
c2pnb368w1|X9.62 curve over a 368 bit binary field
c2tnb431r1|X9.62 curve over a 431 bit binary field
wap-wsg-idm-ecid-wtls1|WTLS curve over a 113 bit binary field
wap-wsg-idm-ecid-wtls3|NIST/SECG/WTLS curve over a 163 bit binary field
wap-wsg-idm-ecid-wtls4|SECG curve over a 113 bit binary field
wap-wsg-idm-ecid-wtls5|X9.62 curve over a 163 bit binary field
wap-wsg-idm-ecid-wtls6|SECG/WTLS curve over a 112 bit prime field
wap-wsg-idm-ecid-wtls7|SECG/WTLS curve over a 160 bit prime field
wap-wsg-idm-ecid-wtls8|WTLS curve over a 112 bit prime field
wap-wsg-idm-ecid-wtls9|WTLS curve over a 160 bit prime field
wap-wsg-idm-ecid-wtls10|NIST/SECG/WTLS curve over a 233 bit binary field
wap-wsg-idm-ecid-wtls11|NIST/SECG/WTLS curve over a 233 bit binary field
wap-wsg-idm-ecid-wtls12|WTLS curve over a 224 bit prime field
Oakley-EC2N-3|\\n\\tIPSec/IKE/Oakley curve #3 over a 155 bit binary field.\\n\\tNot suitable for ECDSA.\\n\\tQuestionable extension field!
Oakley-EC2N-4|\\n\\tIPSec/IKE/Oakley curve #4 over a 185 bit binary field.\\n\\tNot suitable for ECDSA.\\n\\tQuestionable extension field!
brainpoolP160r1|RFC 5639 curve over a 160 bit prime field
brainpoolP160t1|RFC 5639 curve over a 160 bit prime field
brainpoolP192r1|RFC 5639 curve over a 192 bit prime field
brainpoolP192t1|RFC 5639 curve over a 192 bit prime field
brainpoolP224r1|RFC 5639 curve over a 224 bit prime field
brainpoolP224t1|RFC 5639 curve over a 224 bit prime field
brainpoolP256r1|RFC 5639 curve over a 256 bit prime field
brainpoolP256t1|RFC 5639 curve over a 256 bit prime field
brainpoolP320r1|RFC 5639 curve over a 320 bit prime field
brainpoolP320t1|RFC 5639 curve over a 320 bit prime field
brainpoolP384r1|RFC 5639 curve over a 384 bit prime field
brainpoolP384t1|RFC 5639 curve over a 384 bit prime field
brainpoolP512r1|RFC 5639 curve over a 512 bit prime field
brainpoolP512t1|RFC 5639 curve over a 512 bit prime field
SM2|SM2 curve over a 256 bit prime field
`.trim().split('\n').map((row) => {
  const [name, comment] = row.split('|');
  return { name, comment: comment.replace(/\\n/g, '\n').replace(/\\t/g, '\t') };
});

const NIST_NAMES: Readonly<Record<string, string>> = {
  'P-192': 'prime192v1', 'P-224': 'secp224r1', 'P-256': 'prime256v1', 'P-384': 'secp384r1', 'P-521': 'secp521r1',
  'B-163': 'sect163r2', 'B-233': 'sect233r1', 'B-283': 'sect283r1', 'B-409': 'sect409r1', 'B-571': 'sect571r1',
  'K-163': 'sect163k1', 'K-233': 'sect233k1', 'K-283': 'sect283k1', 'K-409': 'sect409k1', 'K-571': 'sect571k1',
};

const ENGINE_NAMES: Readonly<Record<string, string>> = { prime256v1: 'nistp256', secp384r1: 'nistp384', secp521r1: 'nistp521' };

export interface OpenSslCurve {
  readonly name: string;
  readonly nist: string | null;
  readonly bits: number;
  readonly oid: string;
  readonly engine: NistCurve | null;
}

const bitsOf = (comment: string): number => Number(/(\d+)[ -]bit/.exec(comment)?.[1] ?? 0);

function described({ name, comment }: BuiltinCurve): OpenSslCurve {
  const engine = curveNamed(ENGINE_NAMES[name] ?? name) ?? null;
  const nist = Object.entries(NIST_NAMES).find(([, known]) => known === name)?.[0] ?? null;
  return { name, nist, bits: engine?.orderBits ?? bitsOf(comment), oid: objectByText(name)?.oid ?? '', engine };
}

export function openSslCurve(name: string): OpenSslCurve | null {
  const wanted = NIST_NAMES[name] ?? (name === 'secp256r1' ? 'prime256v1' : name === 'secp192r1' ? 'prime192v1' : name);
  const curve = BUILTIN_CURVES.find((candidate) => candidate.name === wanted);
  return curve === undefined ? null : described(curve);
}

export function curveWithIdentifier(oid: string): OpenSslCurve | null {
  const name = objectByIdentifier(oid)?.shortName;
  return name === undefined ? null : openSslCurve(name);
}

export function curveOfEngine(engine: NistCurve): OpenSslCurve {
  const name = Object.entries(ENGINE_NAMES).find(([, known]) => known === engine.name)?.[0] ?? engine.name;
  return openSslCurve(name)!;
}

export function curveListing(): string {
  return BUILTIN_CURVES.map(({ name, comment }) => `  ${name.padEnd(10)}: ${comment}\n`).join('');
}

export function curveParameters({ oid, engine }: OpenSslCurve, encoding: EcEncoding, asDer: boolean): string {
  const encoded = bytesToFileText(encoding.explicit && engine !== null ? explicitCurveParameters(engine, encoding) : der.oid(oid));
  return asDer ? encoded : armourDer(encoded, 'EC PARAMETERS');
}

function explicitTrailer(engine: NistCurve, { generatorForm, withSeed }: EcEncoding): string[] {
  const { p, a, b } = engine.domain;
  const seed = withSeed ? curveSeed(engine) : null;
  return [
    'Field Type: prime-field', ...labeledBignumLines('Prime:', p), ...labeledBignumLines('A:   ', a), ...labeledBignumLines('B:   ', b),
    ...bytesSection(`Generator (${generatorForm}):`, encodedPoint({ curve: engine, point: curveGenerator(engine) }, generatorForm)),
    ...labeledBignumLines('Order: ', engine.order), ...labeledBignumLines('Cofactor: ', 1n), ...(seed === null ? [] : bytesSection('Seed:', seed)),
  ];
}

export function curveTrailer({ name, nist, engine }: OpenSslCurve, encoding: EcEncoding = NAMED_CURVE_ENCODING): string[] {
  if (encoding.explicit && engine !== null) return explicitTrailer(engine, encoding);
  return [`ASN1 OID: ${name}`, ...(nist === null ? [] : [`NIST CURVE: ${nist}`])];
}

export function curveParametersText(curve: OpenSslCurve, encoding: EcEncoding): string {
  return [`EC-Parameters: (${curve.bits} bit)`, ...curveTrailer(curve, encoding)].map((line) => `${line}\n`).join('');
}
