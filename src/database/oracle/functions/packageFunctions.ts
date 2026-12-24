import { RawValue } from './RawValue';
import type { CellValue } from '../../engine/storage/BaseStorage';
import { composeExtendedRowid, composeRestrictedRowid, decodeRowid, restrictedRowidParts, rowidFormat, type RowidParts } from '../executor/RowId';
import { ORACLE_ERRORS, oracleErrorCode } from '../OracleConfig';


import type { SqlFunctionBundle, SqlFunctionImpl } from './types';
import type { UtlNetworkEngine } from '../network/UtlNetworkEngine';
import { PlsqlException } from '../plsql/PlsqlException';
import { hostNowMs } from '../time/OracleHostClock';
import { OracleError } from '../../engine/types/DatabaseError';

const STATISTICS_PREFERENCES: Readonly<Record<string, string>> = {
  CASCADE: 'DBMS_STATS.AUTO_CASCADE', DEGREE: 'NULL', ESTIMATE_PERCENT: 'DBMS_STATS.AUTO_SAMPLE_SIZE', GRANULARITY: 'AUTO', INCREMENTAL: 'FALSE',
  METHOD_OPT: 'FOR ALL COLUMNS SIZE AUTO', NO_INVALIDATE: 'DBMS_STATS.AUTO_INVALIDATE', PUBLISH: 'TRUE', STALE_PERCENT: '10', AUTOSTATS_TARGET: 'AUTO',
  APPROXIMATE_NDV_ALGORITHM: 'REPEAT OR HYPERLOGLOG', INCREMENTAL_STALENESS: 'ALLOW_MIXED_FORMAT', INCREMENTAL_LEVEL: 'PARTITION', TABLE_CACHED_BLOCKS: '1',
  WAIT_TIME_TO_UPDATE_STATS: '0.0033',
};

function rowidPart(pick: (parts: RowidParts) => number): (args: CellValue[]) => CellValue {
  return ([value]) => {
    if (value == null) return null;
    const parts = decodeRowid(String(value));
    if (parts === null) throw new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_01410), ORACLE_ERRORS.ORA_01410.replace(/^ORA-\d+: /, ''));
    return pick(parts);
  };
}

function callingOut(run: (engine: UtlNetworkEngine, argument: string | null) => string): SqlFunctionImpl {
  return ([value], ctx) => {
    const engine = ctx.callOut?.();
    if (engine === undefined) return null;
    try {
      return run(engine, value == null || value === '' ? null : String(value));
    } catch (error) {
      if (!(error instanceof PlsqlException)) throw error;
      throw new OracleError(error.errorCode, error.anonymousText().replace(/^ORA-\d+: /, ''));
    }
  };
}

export const packageFunctions: SqlFunctionBundle = {
  'DBMS_ROWID.ROWID_OBJECT': rowidPart(parts => parts.objectId),
  'DBMS_ROWID.ROWID_RELATIVE_FNO': rowidPart(parts => parts.fileNumber),
  'DBMS_ROWID.ROWID_BLOCK_NUMBER': rowidPart(parts => parts.blockNumber),
  'DBMS_ROWID.ROWID_ROW_NUMBER': rowidPart(parts => parts.rowNumber),
  'DBMS_ROWID.ROWID_TYPE': ([value]) => {
    if (value == null) return 0;
    const format = rowidFormat(String(value));
    if (format === null) throw new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_01410), `${ORACLE_ERRORS.ORA_01410.replace(/^ORA-\d+: /, '')}\nORA-06512: at "SYS.DBMS_ROWID", line 67`);
    return format;
  },
  'DBMS_ROWID.ROWID_CREATE': ([type, objectId, fileNumber, blockNumber, rowNumber]) => {
    if ([type, objectId, fileNumber, blockNumber, rowNumber].some(argument => argument == null)) return null;
    const parts: RowidParts = { objectId: Number(objectId), fileNumber: Number(fileNumber), blockNumber: Number(blockNumber), rowNumber: Number(rowNumber) };
    return Number(type) === 0 ? composeRestrictedRowid(parts) : composeExtendedRowid(parts);
  },
  'DBMS_ROWID.ROWID_TO_RESTRICTED': ([value]) => {
    if (value == null) return null;
    const text = String(value);
    const parts = restrictedRowidParts(text) ?? decodeRowid(text);
    if (parts === null) throw new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_01410), ORACLE_ERRORS.ORA_01410.replace(/^ORA-\d+: /, ''));
    return composeRestrictedRowid(parts);
  },
  'DBMS_RANDOM.VALUE': (args) => {
    if (args.length >= 2) {
      const low = Number(args[0]);
      const high = Number(args[1]);
      return low + Math.random() * (high - low);
    }
    return Math.random();
  },

  'DBMS_RANDOM.STRING': (args) => {
    const opt = args.length > 0 ? String(args[0]).toUpperCase() : 'U';
    const len = args.length > 1 ? Number(args[1]) : 20;
    let chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    if (opt === 'L') chars = 'abcdefghijklmnopqrstuvwxyz';
    if (opt === 'A' || opt === 'X') chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
    if (opt === 'P') chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*';
    let result = '';
    for (let i = 0; i < len; i++) {
      result += chars[Math.floor(Math.random() * chars.length)];
    }
    return result;
  },

  'DBMS_RANDOM.NORMAL': () => {
    const u1 = Math.random();
    const u2 = Math.random();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  },

  'UTL_HTTP.REQUEST': callingOut((engine, url) => engine.request(url)),
  'UTL_INADDR.GET_HOST_ADDRESS': callingOut((engine, host) => engine.hostAddress(host)),
  'UTL_INADDR.GET_HOST_NAME': callingOut((engine, address) => engine.nameOfAddress(address)),

  'DBMS_LOCK.SLEEP': () => null,

  'DBMS_UTILITY.GET_TIME': () => hostNowMs() % 2147483647,

  'DBMS_UTILITY.FORMAT_ERROR_BACKTRACE': () => '',

  'DBMS_UTILITY.FORMAT_ERROR_STACK': () => '',

  'DBMS_METADATA.GET_DDL': (args, ctx) => ctx.metadataFunction('GET_DDL', args),
  'DBMS_METADATA.GET_DEPENDENT_DDL': (args, ctx) => ctx.metadataFunction('GET_DEPENDENT_DDL', args),
  'DBMS_METADATA.GET_GRANTED_DDL': (args, ctx) => ctx.metadataFunction('GET_GRANTED_DDL', args),

  'DBMS_STATS.GET_PREFS': ([name]) => {
    const preference = STATISTICS_PREFERENCES[String(name ?? '').toUpperCase()];
    if (preference === undefined) throw new OracleError(20001, 'Invalid input values for pname');
    return preference;
  },

  'DBMS_STATS.GATHER_TABLE_STATS': () => null,

  'DBMS_STATS.GATHER_SCHEMA_STATS': () => null,

  'DBMS_LOB.GETLENGTH': ([v]) => (v != null ? (v instanceof RawValue ? String(v).length / 2 : String(v).length) : null),

  // UTL_FILE is intentionally absent: it is a PL/SQL-only package served by
  // UtlFileEngine through the interpreter, and is an invalid identifier in
  // SQL (ORA-00904), matching real Oracle.
};
