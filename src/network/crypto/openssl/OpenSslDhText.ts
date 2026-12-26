import { namedGroupOf } from '@/crypto/dh/modp';
import type { DhParameters } from '@/network/pki/pem';
import { labeledBignumLines } from './OpenSslText';

export function dhParametersText(parameters: DhParameters, indent = 4): string {
  const bits = parameters.prime.toString(2).length;
  const named = namedGroupOf(parameters.prime, parameters.generator);
  const lines = [
    `DH Parameters: (${bits} bit)`,
    ...(named !== undefined ? [`GROUP: ${named}`] : [
      ...labeledBignumLines('P:   ', parameters.prime),
      ...labeledBignumLines('G:   ', parameters.generator),
    ]),
  ];
  return lines.map((line) => `${' '.repeat(indent)}${line}`).join('\n');
}
