import type { PSValue } from './PSEnvironment';
import { withMethods } from './objectMethods';
import { psValueToString } from './PSExpansion';
import { PSNumber } from './semantics/PSNumber';
import { tagArray } from './semantics/PSTypes';
import { calling } from './SocketObjects';

const NOT_BASE64 = 'The input is not a valid Base-64 string as it contains a non-base 64 character, more than two padding characters, or an illegal character among the padding characters.';
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

function byteArray(bytes: Uint8Array): PSValue {
  return tagArray([...bytes].map(byte => new PSNumber('byte', byte)), { kind: 'numeric', numeric: 'byte' }) as unknown as PSValue;
}

function bytesOf(value: PSValue): Uint8Array {
  return Uint8Array.from((Array.isArray(value) ? value : [value]).map(Number));
}

function encoding(name: string, codePage: number, charset: BufferEncoding): PSValue {
  return withMethods({ EncodingName: name, CodePage: codePage }, {
    GetBytes: text => byteArray(Buffer.from(psValueToString(text), charset)),
    GetString: bytes => Buffer.from(bytesOf(bytes)).toString(charset),
    GetByteCount: text => Buffer.byteLength(psValueToString(text), charset),
  });
}

export const ENCODING_STATICS: Record<string, PSValue> = {
  utf8: encoding('Unicode (UTF-8)', 65001, 'utf8'),
  unicode: encoding('Unicode', 1200, 'utf16le'),
  ascii: encoding('US-ASCII', 20127, 'latin1'),
  latin1: encoding('Western European (ISO)', 28591, 'latin1'),
};

export function toBase64(value: PSValue): PSValue {
  return Buffer.from(Array.isArray(value) ? bytesOf(value) : Buffer.from(psValueToString(value))).toString('base64');
}

export function fromBase64(value: PSValue): PSValue {
  const text = psValueToString(value).replace(/\s/g, '');
  if (!BASE64.test(text)) throw calling('FromBase64String', 1, NOT_BASE64);
  return byteArray(Buffer.from(text, 'base64'));
}
