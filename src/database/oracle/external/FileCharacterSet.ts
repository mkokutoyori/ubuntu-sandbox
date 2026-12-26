import { fileTextToBytes } from '@/crypto/encoding';
import { clientCharacterSetOf } from '../nls/ClientCharacterSet';
import { CHARACTER_SETS } from '../nls/NlsData';
import { KUP_ERRORS, oracleError } from '../OracleConfig';
import { cartridgeFailure } from './CartridgeFailure';

const DATABASE_ENCODINGS: ReadonlySet<string> = new Set(['AL32UTF8', 'UTF8']);

export function decoderOf(characterSet: string | null): (content: string) => string {
  const name = characterSet?.toUpperCase();
  if (name === undefined || DATABASE_ENCODINGS.has(name)) return content => content;
  if (!CHARACTER_SETS.includes(name)) throw cartridgeFailure('ODCIEXTTABLEOPEN', oracleError(KUP_ERRORS.CHARACTER_SET, characterSet!));
  const client = clientCharacterSetOf(name);
  return content => client.toServer(Array.from(fileTextToBytes(content), byte => String.fromCharCode(byte)).join(''));
}
