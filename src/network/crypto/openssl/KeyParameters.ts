import type { DhParameters } from '@/crypto/dh/keys';
import type { DsaDomain, DsaGenerationProof } from '@/crypto/dsa';
import { fileTextToBytes } from '@/crypto/encoding';
import { oidValue, parseDer, TAG } from '@/network/pki/der/Asn1';
import { NAMED_CURVE_ENCODING, type EcEncoding } from '@/network/pki/der/EcEncoding';
import { curveOfIdentifier } from '@/network/pki/der/X509Der';
import { armourDer, derFromPem, dhParametersToPem, dsaParametersToPem, isDerText, pemToDhParameters, pemToDsaParameters, splitPemChain } from '@/network/pki/pem';
import { dsaParametersText } from './KeyText';
import { curveOfEngine, curveWithIdentifier, curveParameters, curveParametersText, type OpenSslCurve } from './OpenSslCurves';
import { dhParametersText } from './OpenSslDhText';
import { DECODE_UNSUPPORTED, storeOpenFailed, withErrors, type QueuedError } from './OpenSslErrorQueue';
import type { OpenSslHost } from './OpenSslHost';
import { loaded, refused, type Loaded } from './OpenSslIo';

export type KeyParameters =
  | { readonly kind: 'EC'; readonly curve: OpenSslCurve; readonly encoding: EcEncoding }
  | { readonly kind: 'DH'; readonly parameters: DhParameters; readonly proof?: DsaGenerationProof }
  | { readonly kind: 'DSA'; readonly domain: DsaDomain; readonly proof?: DsaGenerationProof };

export const NO_SUPPORTED_DATA = (type: string): QueuedError => ({
  code: 0x1e08010c, library: 'DECODER routines', routine: 'OSSL_DECODER_from_bio', reason: 'unsupported', file: '../crypto/encode_decode/decoder_lib.c', line: 101,
  data: `No supported data to decode. Input type: ${type}`,
});

function ellipticCurve(der: string): KeyParameters | null {
  try {
    const node = parseDer(fileTextToBytes(der));
    if (node.tag === TAG.SEQUENCE) {
      const { curve, encoding } = curveOfIdentifier(node);
      return { kind: 'EC', curve: curveOfEngine(curve), encoding };
    }
    const curve = curveWithIdentifier(oidValue(node));
    return curve === null ? null : { kind: 'EC', curve, encoding: NAMED_CURVE_ENCODING };
  } catch { return null; }
}

function diffieHellman(pem: string): KeyParameters | null {
  const parameters = pemToDhParameters(pem);
  return parameters === null ? null : { kind: 'DH', parameters };
}

function digitalSignature(pem: string): KeyParameters | null {
  const domain = pemToDsaParameters(pem);
  return domain === null ? null : { kind: 'DSA', domain };
}

const READERS: readonly (readonly [string, (block: string) => KeyParameters | null])[] = [
  ['EC PARAMETERS', (block) => ellipticCurve(derFromPem(block) ?? '')], ['DH PARAMETERS', diffieHellman], ['X9.42 DH PARAMETERS', diffieHellman],
  ['DSA PARAMETERS', digitalSignature],
];

export function keyParametersFrom(text: string, asDer: boolean): KeyParameters | null {
  if (asDer) return ellipticCurve(text) ?? diffieHellman(armourDer(text, 'DH PARAMETERS'));
  for (const block of splitPemChain(text)) {
    const reader = READERS.find(([label]) => block.includes(`BEGIN ${label}-`));
    if (reader !== undefined) return reader[1](block);
  }
  return null;
}

export function loadKeyParameters<K extends KeyParameters['kind']>(
  host: OpenSslHost, path: string | undefined, kind: K, asDer = false,
): Loaded<Extract<KeyParameters, { readonly kind: K }>> {
  const standard = path === undefined || path === '-';
  const errno = standard ? null : host.readErrno(path);
  if (errno !== null) return refused(withErrors(host, `Could not open file or uri for loading params of ${kind} parameters from ${path}`, storeOpenFailed(path!, errno)));
  const text = (standard ? host.stdin() : host.readFile(path)) ?? '';
  const parameters = keyParametersFrom(text, asDer || isDerText(text));
  if (parameters === null) {
    return refused(withErrors(host, `Could not read params of ${kind} parameters from ${path ?? '<stdin>'}`, text.includes('-----BEGIN ') ? [DECODE_UNSUPPORTED] : []));
  }
  return parameters.kind === kind
    ? loaded(parameters as Extract<KeyParameters, { readonly kind: K }>) : refused(`Unable to load ${kind} parameters from ${path ?? '<stdin>'} (unexpected parameters type)`);
}

export function keyParametersContent(parameters: KeyParameters, asDer: boolean): string {
  if (parameters.kind === 'EC') return curveParameters(parameters.curve, parameters.encoding, asDer);
  const pem = parameters.kind === 'DH' ? dhParametersToPem(parameters.parameters) : dsaParametersToPem(parameters.domain);
  return asDer ? derFromPem(pem) ?? '' : pem;
}

export function keyParametersText(parameters: KeyParameters, indent = 0): string {
  if (parameters.kind === 'EC') return curveParametersText(parameters.curve, parameters.encoding);
  if (parameters.kind === 'DH') return `${dhParametersText(parameters.parameters, indent, parameters.proof)}\n`;
  return dsaParametersText(parameters.domain, parameters.proof).map((row) => `${row}\n`).join('');
}
