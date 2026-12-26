import { parseCells } from '../functions/TypeInstance';
import { pbkdf2 } from '@/crypto/kdf/pbkdf2';
import { SHA256 } from '@/crypto/hash';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@/crypto/encoding';
import { systemRandom } from '@/crypto/random';
import { createDataKey, rewrapDataKey, seal, unseal, type MasterKeyRing, type SealedData, type WrappedKey } from '../security/TdeCipher';
import type { DataPumpDump, DumpTableEntry } from './DataPumpEngine';

export type EncryptionScope = 'ALL' | 'DATA_ONLY' | 'ENCRYPTED_COLUMNS_ONLY' | 'METADATA_ONLY' | 'NONE';
export type EncryptionMode = 'DUAL' | 'PASSWORD' | 'TRANSPARENT';

export interface DumpEncryption {
  readonly scope: EncryptionScope;
  readonly algorithm: string;
  readonly password: string | null;
  readonly masterKeyId: string | null;
}

export interface SealedPart {
  readonly salt: string | null;
  readonly passwordKey: WrappedKey | null;
  readonly databaseKey: WrappedKey | null;
  readonly payload: SealedData;
}

export type OpenedDump =
  | { readonly ok: true; readonly dump: DataPumpDump }
  | { readonly ok: false; readonly reason: 'PASSWORD_MISSING' | 'PASSWORD_WRONG' | 'NO_MASTER_KEY' };

export const DEFAULT_DUMP_ALGORITHM = 'AES128';
const PASSWORD_KEY_ID = 'PASSWORD';
const SALT_BYTES = 16;
const PASSWORD_KEY_BYTES = 32;
const ITERATIONS = 1024;

function passwordRing(password: string, salt: string): MasterKeyRing {
  const key = pbkdf2(SHA256, utf8ToBytes(password), hexToBytes(salt), ITERATIONS, PASSWORD_KEY_BYTES);
  return { masterKey: (id) => (id === PASSWORD_KEY_ID ? key : null) };
}

const hasEncryptedColumn = (table: DumpTableEntry): boolean => table.columns.some((column) => column.encryption !== undefined);

function hidesRows(scope: EncryptionScope, table: DumpTableEntry): boolean {
  if (scope === 'ENCRYPTED_COLUMNS_ONLY') return hasEncryptedColumn(table);
  return scope === 'ALL' || scope === 'DATA_ONLY';
}

function clearPart(dump: DataPumpDump, scope: EncryptionScope): DataPumpDump {
  const everything = scope !== 'ENCRYPTED_COLUMNS_ONLY';
  const tables = dump.tables.map((table) => ({
    ...(everything ? { schema: '', name: '', columns: [], constraints: [] } : table), rows: hidesRows(scope, table) ? [] : table.rows,
  }));
  return everything ? { format: dump.format, version: dump.version, mode: dump.mode, exportedAt: dump.exportedAt, tables } : { ...dump, tables };
}

export function leavesEncryptedRowsClear(scope: EncryptionScope): boolean {
  return scope === 'NONE' || scope === 'METADATA_ONLY';
}

export function sealDump(dump: DataPumpDump, encryption: DumpEncryption, keyring: MasterKeyRing): DataPumpDump {
  const { scope, algorithm, password, masterKeyId } = encryption;
  if (scope === 'NONE') return dump;
  const salt = password === null ? null : bytesToHex(systemRandom(SALT_BYTES));
  const byPassword = password === null || salt === null ? null : passwordRing(password, salt);
  const master = masterKeyId === null ? null : keyring.masterKey(masterKeyId);
  const passwordKey = byPassword === null ? null : createDataKey(algorithm, PASSWORD_KEY_ID, byPassword.masterKey(PASSWORD_KEY_ID)!);
  const databaseKey = masterKeyId === null || master === null ? null
    : passwordKey === null || byPassword === null ? createDataKey(algorithm, masterKeyId, master) : rewrapDataKey(passwordKey, byPassword, masterKeyId, master);
  const hidden = JSON.stringify({ ...dump, tables: dump.tables.map((table) => (hidesRows(scope, table) ? table : { ...table, rows: [] })) });
  const payload = passwordKey !== null && byPassword !== null ? seal(hidden, passwordKey, byPassword) : seal(hidden, databaseKey!, keyring);
  return { ...clearPart(dump, scope), sealed: { salt, passwordKey, databaseKey, payload: payload! } };
}

function reunited(hidden: string, clear: DataPumpDump): DataPumpDump {
  const dump = parseCells(hidden) as DataPumpDump;
  return { ...dump, tables: dump.tables.map((table, index) => ({ ...table, rows: table.rows.length > 0 ? table.rows : clear.tables[index].rows })) };
}

export function openDump(dump: DataPumpDump, password: string | null, keyring: MasterKeyRing): OpenedDump {
  const { sealed } = dump;
  if (sealed === undefined) return { ok: true, dump };
  const { databaseKey, passwordKey, salt, payload } = sealed;
  if (databaseKey !== null) {
    const hidden = unseal({ ...payload, key: databaseKey }, keyring);
    if (hidden !== null) return { ok: true, dump: reunited(hidden, dump) };
  }
  if (passwordKey !== null && salt !== null && password !== null) {
    try {
      return { ok: true, dump: reunited(unseal({ ...payload, key: passwordKey }, passwordRing(password, salt))!, dump) };
    } catch {
      return { ok: false, reason: databaseKey === null ? 'PASSWORD_WRONG' : 'NO_MASTER_KEY' };
    }
  }
  return { ok: false, reason: databaseKey === null ? 'PASSWORD_MISSING' : 'NO_MASTER_KEY' };
}
