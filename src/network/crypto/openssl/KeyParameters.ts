import { fileTextToBytes } from '@/crypto/encoding';
import { oidValue, parseDer } from '@/network/pki/der/Asn1';
import { armourDer, derFromPem, dhParametersToPem, pemToDhParameters, splitPemChain, type DhParameters } from '@/network/pki/pem';
import { dhParametersText } from './OpenSslDhText';
import { curveOfIdentifier, curveParameters, curveParametersText, type OpenSslCurve } from './OpenSslCurves';
import type { QueuedError } from './OpenSslErrorQueue';

export type KeyParameters =
  | { readonly kind: 'EC'; readonly curve: OpenSslCurve }
  | { readonly kind: 'DH'; readonly parameters: DhParameters };

export const NO_SUPPORTED_DATA = (type: string): QueuedError => ({
  code: 0x1e08010c, library: 'DECODER routines', routine: 'OSSL_DECODER_from_bio', reason: 'unsupported', file: '../crypto/encode_decode/decoder_lib.c', line: 101,
  data: `No supported data to decode. Input type: ${type}`,
});

function ellipticCurve(der: string): KeyParameters | null {
  try {
    const curve = curveOfIdentifier(oidValue(parseDer(fileTextToBytes(der))));
    return curve === null ? null : { kind: 'EC', curve };
  } catch { return null; }
}

function diffieHellman(pem: string): KeyParameters | null {
  const parameters = pemToDhParameters(pem);
  return parameters === null ? null : { kind: 'DH', parameters };
}

export function keyParametersFrom(text: string, asDer: boolean): KeyParameters | null {
  if (asDer) return ellipticCurve(text) ?? diffieHellman(armourDer(text, 'DH PARAMETERS'));
  for (const block of splitPemChain(text)) {
    if (block.includes('BEGIN EC PARAMETERS')) return ellipticCurve(derFromPem(block) ?? '');
    if (block.includes('BEGIN DH PARAMETERS')) return diffieHellman(block);
  }
  return null;
}

export function keyParametersContent(parameters: KeyParameters, asDer: boolean): string {
  if (parameters.kind === 'EC') return curveParameters(parameters.curve.oid, asDer);
  const pem = dhParametersToPem(parameters.parameters);
  return asDer ? derFromPem(pem) ?? '' : pem;
}

export function keyParametersText(parameters: KeyParameters, indent = 0): string {
  return parameters.kind === 'EC' ? curveParametersText(parameters.curve) : `${dhParametersText(parameters.parameters, indent)}\n`;
}
