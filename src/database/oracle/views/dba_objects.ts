/**
 * DBA_OBJECTS — every schema object, from the catalog object
 * enumerator (tables, views, indexes, sequences, dictionary views …).
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber, oracleDate } from '../../engine/catalog/DataType';
import { registerView } from './registry';

const EDITIONABLE_TYPES: ReadonlySet<string> = new Set(['FUNCTION', 'PACKAGE', 'PACKAGE BODY', 'PROCEDURE', 'SYNONYM', 'TRIGGER', 'TYPE', 'TYPE BODY', 'VIEW', 'LIBRARY']);
const COLLATED_TYPES: ReadonlySet<string> = new Set(['FUNCTION', 'PACKAGE', 'PROCEDURE', 'TABLE', 'TRIGGER', 'TYPE', 'VIEW']);

registerView({
  name: 'DBA_OBJECTS',
  comment: 'Database objects',
  query({ catalog }) {
    const rows = catalog.enumerateObjects().map(o => [
      o.owner, o.name, o.subobject, o.objectId, o.dataObjectId,
      o.type, o.created.toISOString(), o.lastDdl.toISOString(),
      o.timestamp, o.status, o.temporary, o.generated, o.secondary,
      o.namespace, null, o.oracleMaintained === 'Y' ? 'METADATA LINK' : 'NONE', EDITIONABLE_TYPES.has(o.type) ? 'Y' : null, o.oracleMaintained,
      'N', COLLATED_TYPES.has(o.type) ? 'USING_NLS_COMP' : null, 'N', 'N', 'N', 'N', null, null, null, null,
    ]);
    return queryResult(
      [
        { name: 'OWNER', dataType: oracleVarchar2(128) },
        { name: 'OBJECT_NAME', dataType: oracleVarchar2(128) },
        { name: 'SUBOBJECT_NAME', dataType: oracleVarchar2(128) },
        { name: 'OBJECT_ID', dataType: oracleNumber(10) },
        { name: 'DATA_OBJECT_ID', dataType: oracleNumber(10) },
        { name: 'OBJECT_TYPE', dataType: oracleVarchar2(23) },
        { name: 'CREATED', dataType: oracleDate() },
        { name: 'LAST_DDL_TIME', dataType: oracleDate() },
        { name: 'TIMESTAMP', dataType: oracleVarchar2(19) },
        { name: 'STATUS', dataType: oracleVarchar2(7) },
        { name: 'TEMPORARY', dataType: oracleVarchar2(1) },
        { name: 'GENERATED', dataType: oracleVarchar2(1) },
        { name: 'SECONDARY', dataType: oracleVarchar2(1) },
        { name: 'NAMESPACE', dataType: oracleNumber(10) },
        { name: 'EDITION_NAME', dataType: oracleVarchar2(128) },
        { name: 'SHARING', dataType: oracleVarchar2(18) },
        { name: 'EDITIONABLE', dataType: oracleVarchar2(1) },
        { name: 'ORACLE_MAINTAINED', dataType: oracleVarchar2(1) },
        { name: 'APPLICATION', dataType: oracleVarchar2(1) },
        { name: 'DEFAULT_COLLATION', dataType: oracleVarchar2(100) },
        { name: 'DUPLICATED', dataType: oracleVarchar2(1) },
        { name: 'SHARDED', dataType: oracleVarchar2(1) },
        { name: 'IMPORTED_OBJECT', dataType: oracleVarchar2(1) },
        { name: 'SYNCHRONOUS_DUPLICATED', dataType: oracleVarchar2(1) },
        { name: 'CREATED_APPID', dataType: oracleNumber(10) },
        { name: 'CREATED_VSNID', dataType: oracleNumber(10) },
        { name: 'MODIFIED_APPID', dataType: oracleNumber(10) },
        { name: 'MODIFIED_VSNID', dataType: oracleNumber(10) },
      ],
      rows
    );
  },
});
