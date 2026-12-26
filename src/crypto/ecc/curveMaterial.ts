import { bytesToHex, hexToBytes } from '../encoding';
import type { CurvePoint, CurveSignature, NistCurve } from './nistCurve';
import { BP256, BP384, BP512, K1_256, P192, P224, P256, P384, P521 } from './nistCurves';

const CURVES_NAMED_BY_LENGTH: readonly NistCurve[] = [P256, P384, P521];
const CURVES: readonly NistCurve[] = [...CURVES_NAMED_BY_LENGTH, K1_256, P224, P192, BP256, BP384, BP512];

const toHex = (value: bigint, bytes: number): string => value.toString(16).padStart(2 * bytes, '0');
const fromHex = (hex: string): bigint => BigInt(`0x${hex}`);

export interface EcPublic { readonly curve: NistCurve; readonly point: CurvePoint }
export interface EcPrivate extends EcPublic { readonly scalar: bigint }

function pointHex(curve: NistCurve, point: CurvePoint): string {
  return `04${toHex(point.x, curve.fieldBytes)}${toHex(point.y, curve.fieldBytes)}`;
}

const suffix = (curve: NistCurve): string => (CURVES_NAMED_BY_LENGTH.includes(curve) ? '' : `:${curve.name}`);

function pointOf(hex: string, name?: string): EcPublic | null {
  const candidates = name === undefined ? CURVES_NAMED_BY_LENGTH : CURVES.filter((candidate) => candidate.name === name);
  const curve = candidates.find((candidate) => hex.length === 2 + 4 * candidate.fieldBytes);
  if (curve === undefined || !/^04[0-9a-f]+$/i.test(hex)) return null;
  const middle = 2 + 2 * curve.fieldBytes;
  return { curve, point: { x: fromHex(hex.slice(2, middle)), y: fromHex(hex.slice(middle)) } };
}

export function ecPublicToMaterial(curve: NistCurve, point: CurvePoint): string {
  return `ec-pub:${pointHex(curve, point)}${suffix(curve)}`;
}

export function ecPrivateToMaterial(curve: NistCurve, scalar: bigint, point: CurvePoint = curve.publicKey(scalar)): string {
  return `ec-priv:${toHex(scalar, curve.fieldBytes)}:${pointHex(curve, point)}${suffix(curve)}`;
}

export function materialToEcPublic(material: string): EcPublic | null {
  const parts = material.split(':');
  if (parts[0] === 'ec-pub') return pointOf(parts[1] ?? '', parts[2]);
  return parts[0] === 'ec-priv' ? pointOf(parts[2] ?? '', parts[3]) : null;
}

export function materialToEcPrivate(material: string): EcPrivate | null {
  const parts = material.split(':');
  const known = parts[0] === 'ec-priv' ? pointOf(parts[2] ?? '', parts[3]) : null;
  return known === null || !/^[0-9a-f]+$/i.test(parts[1]) ? null : { ...known, scalar: fromHex(parts[1]) };
}

export function ecPublicPartOf(material: string): string {
  const known = materialToEcPublic(material);
  return known === null ? material : ecPublicToMaterial(known.curve, known.point);
}

export function curveSignatureToHex(curve: NistCurve, signature: CurveSignature): string {
  return toHex(signature.r, curve.fieldBytes) + toHex(signature.s, curve.fieldBytes);
}

export function hexToCurveSignature(hex: string): CurveSignature | null {
  if (hex.length === 0 || hex.length % 4 !== 0 || !/^[0-9a-f]+$/i.test(hex)) return null;
  return { r: fromHex(hex.slice(0, hex.length / 2)), s: fromHex(hex.slice(hex.length / 2)) };
}

export function ecPointBytes({ curve, point }: EcPublic): Uint8Array {
  return hexToBytes(pointHex(curve, point));
}

export function ecPointFromBytes(curve: NistCurve, bytes: Uint8Array): EcPublic | null {
  if (bytes[0] === 0x04) {
    const point = curve.decodePoint(bytes);
    return point === null ? null : { curve, point };
  }
  if (bytes[0] === 0x06 || bytes[0] === 0x07) {
    const point = curve.decodePoint(Uint8Array.of(0x04, ...bytes.slice(1)));
    return point === null || Number(point.y & 1n) !== (bytes[0] & 1) ? null : { curve, point };
  }
  if (bytes.length !== 1 + curve.fieldBytes || (bytes[0] !== 0x02 && bytes[0] !== 0x03)) return null;
  const point = curve.decompress(fromHex(bytesToHex(bytes.slice(1))), bytes[0] === 0x03);
  return point === null ? null : { curve, point };
}

export interface CurveDomain { readonly p: bigint; readonly a: bigint; readonly b: bigint; readonly order: bigint }

export function curveOfDomain({ p, a, b, order }: CurveDomain): NistCurve | undefined {
  return CURVES.find((curve) => curve.domain.p === p && curve.domain.a === a && curve.domain.b === b && curve.order === order);
}

export function curveGenerator({ domain }: NistCurve): CurvePoint {
  return { x: domain.gx, y: domain.gy };
}

export function isGenerator({ curve, point }: EcPublic): boolean {
  return point.x === curve.domain.gx && point.y === curve.domain.gy;
}

export function curveNamed(name: string): NistCurve | undefined {
  return CURVES.find((curve) => curve.name === name);
}
