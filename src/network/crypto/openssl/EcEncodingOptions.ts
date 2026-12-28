import type { PkiPrivateKey, PkiPublicKey } from '@/network/pki/PkiKeyPair';
import { carriedEncoding, NAMED_CURVE_ENCODING, type EcEncoding, type PointForm } from '@/network/pki/der/EcEncoding';
import type { OpenSslResult } from './OpenSslHost';
import type { CommandLine } from './OpenSslOptions';

const POINT_FORMS: readonly PointForm[] = ['uncompressed', 'compressed', 'hybrid'];
const PARAMETER_ENCODINGS: readonly string[] = ['named_curve', 'explicit'];

export const isParameterEncoding = (name: string): boolean => PARAMETER_ENCODINGS.includes(name);

export interface EncodingChoice { readonly form?: PointForm; readonly explicit?: boolean }

export function encodingChoice(line: CommandLine, formOption: string, parametersOption: string): EncodingChoice | { readonly refusal: OpenSslResult } {
  for (const [name, value] of line.inOrder()) {
    const allowed: readonly string[] = name === formOption ? POINT_FORMS : name === parametersOption ? PARAMETER_ENCODINGS : [value];
    if (!allowed.includes(value)) return { refusal: line.usageError(`${line.prog}: Value must be one of:\n${allowed.map((choice) => `\t${choice}`).join('\n')}`) };
  }
  const [form, parameters] = [line.value(formOption) as PointForm | undefined, line.value(parametersOption)];
  return { ...(form === undefined ? {} : { form }), ...(parameters === undefined ? {} : { explicit: parameters === 'explicit' }) };
}

export function chosenEncoding({ form, explicit }: EncodingChoice, current: EcEncoding = NAMED_CURVE_ENCODING): EcEncoding {
  return { ...current, ...(form === undefined ? {} : { pointForm: form, generatorForm: form }), ...(explicit === undefined ? {} : { explicit }) };
}

export const generatedKeyEncoding = (parameters: EcEncoding): EcEncoding => ({ ...parameters, pointForm: 'uncompressed' });

export function withEncoding<K extends PkiPublicKey | PkiPrivateKey>({ encoding: _previous, ...key }: K, encoding: EcEncoding): K {
  return { ...key, ...carriedEncoding(encoding) } as K;
}
