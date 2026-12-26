import { fileTextOfWireString } from '@/crypto/encoding';
import { clientCharacterSetOf } from '../nls/ClientCharacterSet';
import { CHARACTER_SETS } from '../nls/NlsData';
import { KUP_ERRORS, oracleError } from '../OracleConfig';
import { cartridgeFailure } from './CartridgeFailure';

const DATABASE_ENCODINGS: ReadonlySet<string> = new Set(['AL32UTF8', 'UTF8']);

export type FileDecoder = (bytes: string) => string;

export function decoderOf(characterSet: string | null): FileDecoder {
  const name = characterSet?.toUpperCase();
  if (name === undefined || DATABASE_ENCODINGS.has(name)) return fileTextOfWireString;
  if (!CHARACTER_SETS.includes(name)) throw cartridgeFailure('ODCIEXTTABLEOPEN', oracleError(KUP_ERRORS.CHARACTER_SET, characterSet!));
  const client = clientCharacterSetOf(name);
  return bytes => client.toServer(bytes);
}
