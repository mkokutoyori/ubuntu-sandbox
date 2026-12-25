import type { CellValue } from '../../engine/storage/BaseStorage';
import { exactName } from '../naming/QuotedNames';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import { packageFailure } from '../packages/packageFailure';
import type { OracleError } from '../../engine/types/DatabaseError';
import {
  DEPENDENT_OBJECT_TYPES, DICTIONARY_OBJECT_TYPES, GRANTED_OBJECT_TYPES,
  type DependentObjectType, type DictionaryDdl, type DictionaryObjectType, type GrantedObjectType,
} from './DictionaryDdl';

export type MetadataFunction = 'GET_DDL' | 'GET_DEPENDENT_DDL' | 'GET_GRANTED_DDL';

const ENTRY_LINE: Readonly<Record<MetadataFunction, number>> = { GET_DDL: 9734, GET_DEPENDENT_DDL: 9829, GET_GRANTED_DDL: 9885 };

const OBJECT_TYPES: Readonly<Record<MetadataFunction, ReadonlySet<string>>> = {
  GET_DDL: DICTIONARY_OBJECT_TYPES, GET_DEPENDENT_DDL: DEPENDENT_OBJECT_TYPES, GET_GRANTED_DDL: GRANTED_OBJECT_TYPES,
};

const PRIVILEGED_OBJECT_TYPES: ReadonlySet<string> = new Set(['USER', 'ROLE', 'PROFILE', 'TABLESPACE']);

function trace(...frames: readonly (readonly [string, number])[]): string[] {
  return frames.map(([unit, line]) => `ORA-06512: at "SYS.${unit}", line ${line}`);
}

function invalidType(caller: MetadataFunction, written: string, calledFrom: readonly string[]): OracleError {
  return packageFailure(oracleError(ORACLE_ERRORS.ORA_31600, written, 'OBJECT_TYPE', caller), ...trace(
    ['DBMS_METADATA', 6731], ['DBMS_METADATA', 6516], ['DBMS_SYS_ERROR', 105], ['DBMS_METADATA_INT', 4166], ['DBMS_METADATA_INT', 4643],
    ['DBMS_METADATA_INT', 9660], ['DBMS_METADATA', 6459], ['DBMS_METADATA', 6572], ['DBMS_METADATA', ENTRY_LINE[caller]],
  ), ...calledFrom);
}

function objectNotFound(objectType: string, name: string, schema: string, calledFrom: readonly string[]): OracleError {
  const frames: (readonly [string, number])[] = objectType === 'TABLE'
    ? [['DBMS_METADATA', 2588], ['DBMS_METADATA', 2827], ['DBMS_METADATA', 3608], ['DBMS_METADATA', 5008], ['DBMS_METADATA', 5336], ['DBMS_METADATA', 6702]]
    : [['DBMS_METADATA', 6718]];
  return packageFailure(oracleError(ORACLE_ERRORS.ORA_31603, name, objectType, schema), ...trace(['DBMS_METADATA', 6731], ['DBMS_SYS_ERROR', 105], ...frames, ['DBMS_METADATA', ENTRY_LINE.GET_DDL]), ...calledFrom);
}

function noneFound(caller: MetadataFunction, objectType: string, calledFrom: readonly string[]): OracleError {
  return packageFailure(oracleError(ORACLE_ERRORS.ORA_31608, objectType), ...trace(['DBMS_METADATA', 6731], ['DBMS_SYS_ERROR', 86], ['DBMS_METADATA', 6722], ['DBMS_METADATA', ENTRY_LINE[caller]]), ...calledFrom);
}

export class MetadataApi {
  constructor(
    private readonly dictionary: DictionaryDdl,
    private readonly currentSchema: string,
    private readonly seesEverySchema: boolean,
    private readonly calledFrom: readonly string[],
  ) {}

  call(caller: MetadataFunction, args: readonly CellValue[]): CellValue {
    const objectType = String(args[0] ?? '').toUpperCase();
    if (!OBJECT_TYPES[caller].has(objectType)) throw invalidType(caller, objectType, this.calledFrom);
    const written = args[1] === null || args[1] === undefined ? '' : exactName(String(args[1]));
    if (caller === 'GET_GRANTED_DDL') {
      const granted = this.seesEverySchema ? this.dictionary.grantedDdl(objectType as GrantedObjectType, written || this.currentSchema) : null;
      if (granted === null) throw noneFound(caller, objectType, this.calledFrom);
      return granted;
    }
    const schema = args[2] ? exactName(String(args[2])) : this.currentSchema;
    const visible = this.seesEverySchema || ((schema === this.currentSchema || schema === 'PUBLIC') && !PRIVILEGED_OBJECT_TYPES.has(objectType));
    if (caller === 'GET_DEPENDENT_DDL') {
      const dependent = visible ? this.dictionary.dependentDdl(objectType as DependentObjectType, written, schema) : null;
      if (dependent === null) throw noneFound(caller, objectType, this.calledFrom);
      return dependent;
    }
    const ddl = visible ? this.dictionary.ddlOf(objectType as DictionaryObjectType, written, schema) : null;
    if (ddl === null) throw objectNotFound(objectType, written, schema, this.calledFrom);
    return ddl;
  }
}
