import { bigToBytes, curveGenerator, ecPointBytes, type EcPublic, type NistCurve } from '@/crypto/ecc';
import { hexToBytes } from '@/crypto/encoding';
import { der } from './Asn1';

export type PointForm = 'uncompressed' | 'compressed' | 'hybrid';

export interface EcEncoding {
  readonly pointForm: PointForm;
  readonly generatorForm: PointForm;
  readonly explicit: boolean;
  readonly withSeed: boolean;
  readonly withPublicKey: boolean;
}

export const NAMED_CURVE_ENCODING: EcEncoding = {
  pointForm: 'uncompressed', generatorForm: 'uncompressed', explicit: false, withSeed: true, withPublicKey: true,
};

const PRIME_FIELD = '1.2.840.10045.1.1';
const FORM_OCTETS: Readonly<Record<PointForm, number>> = { uncompressed: 0x04, compressed: 0x02, hybrid: 0x06 };

const SEEDS: Readonly<Record<string, string>> = {
  prime192v1: '3045ae6fc8422f64ed579528d38120eae12196d5', secp224r1: 'bd71344799d5c7fcdc45b59fa3b9ab8f6a948bc5',
  nistp256: 'c49d360886e704936a6678e1139d26b7819f7e90', nistp384: 'a335926aa319a27a1d00896a6773a4827acdac73',
  nistp521: 'd09e8800291cb85396cc6717393284aaa0da64ba',
};

export function carriedEncoding(encoding: EcEncoding): { readonly encoding?: EcEncoding } {
  const names = Object.keys(NAMED_CURVE_ENCODING) as (keyof EcEncoding)[];
  return names.every((name) => encoding[name] === NAMED_CURVE_ENCODING[name]) ? {} : { encoding };
}

export function curveSeed(curve: NistCurve): Uint8Array | null {
  const seed = SEEDS[curve.name];
  return seed === undefined ? null : hexToBytes(seed);
}

export function encodedPoint(key: EcPublic, form: PointForm): Uint8Array {
  const plain = ecPointBytes(key);
  if (form === 'uncompressed') return plain;
  const encoded = form === 'compressed' ? plain.slice(0, 1 + key.curve.fieldBytes) : Uint8Array.from(plain);
  encoded[0] = FORM_OCTETS[form] | Number(key.point.y & 1n);
  return encoded;
}

export const pointFormOf = ([first]: Uint8Array): PointForm => (first === FORM_OCTETS.uncompressed ? 'uncompressed' : first >= FORM_OCTETS.hybrid ? 'hybrid' : 'compressed');

export function explicitCurveParameters(curve: NistCurve, { generatorForm, withSeed }: EcEncoding): Uint8Array {
  const { p, a, b } = curve.domain;
  const element = (value: bigint): Uint8Array => der.octetString(bigToBytes(value, curve.fieldBytes));
  const seed = withSeed ? curveSeed(curve) : null;
  return der.sequence(
    der.integer(1n), der.sequence(der.oid(PRIME_FIELD), der.integer(p)), der.sequence(element(a), element(b), ...(seed === null ? [] : [der.bitString(seed)])),
    der.octetString(encodedPoint({ curve, point: curveGenerator(curve) }, generatorForm)), der.integer(curve.order), der.integer(1n),
  );
}
