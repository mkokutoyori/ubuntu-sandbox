/**
 * DBA_LOBS — every LOB / CLOB / NCLOB / BLOB / BFILE column in the
 * catalog. Rows derive directly from the real column types stored on
 * each table — no fabricated data, no separate LOB registry.
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber } from '../../engine/catalog/DataType';
import { findUserType } from '../functions/TypeElements';
import { ColumnLayout } from '../nested/ColumnLayout';
import { dataLengthOf } from './dba_tab_columns';
import { registerView } from './registry';

const LOB_TYPES = new Set(['CLOB', 'NCLOB', 'BLOB', 'BFILE']);

const padded = (value: number, width: number): string => String(value).padStart(width, '0');

registerView({
  name: 'DBA_LOBS',
  comment: 'LOB columns',
  query({ storage, catalog, instance }) {
    const rows: (string | number | null)[][] = [];
    const layout = new ColumnLayout(instance.types, dataLengthOf);
    for (const t of storage.getAllTables()) {
      for (const place of layout.of(t)) {
        const typeName = place.dataType.name.toUpperCase();
        const user = place.typeOwner === null ? undefined : findUserType(instance.types, `${place.typeOwner}.${typeName}`, t.schema);
        const largeVarray = user?.form === 'collection' && user.type.collType === 'VARRAY' && layout.isLargeVarray(user.type);
        if (!LOB_TYPES.has(typeName) && !largeVarray) continue;
        const suffix = `${padded(catalog.objectIdOf(t.schema, t.name) ?? 0, 10)}C${padded(place.internalId, 5)}$$`;
        rows.push([
          t.schema, t.name, place.item,
          `SYS_LOB${suffix}`, t.tablespace ?? 'USERS', `SYS_IL${suffix}`,
          8192, null, null, null,
          'NO', 'YES', 'NO', 'NO', 'NO',
          'YES', typeName === 'CLOB' || typeName === 'NCLOB' ? 'ENDIAN NEUTRAL' : 'NOT APPLICABLE',
          'NO', (t.tablespace ?? 'USERS').toUpperCase() === 'SYSTEM' ? 'NO' : 'YES', 'YES', 'DEFAULT', null, 'NO', 4000,
        ]);
      }
    }
    return queryResult(
      [
        { name: 'OWNER', dataType: oracleVarchar2(128) },
        { name: 'TABLE_NAME', dataType: oracleVarchar2(128) },
        { name: 'COLUMN_NAME', dataType: oracleVarchar2(4000) },
        { name: 'SEGMENT_NAME', dataType: oracleVarchar2(128) },
        { name: 'TABLESPACE_NAME', dataType: oracleVarchar2(30) },
        { name: 'INDEX_NAME', dataType: oracleVarchar2(128) },
        { name: 'CHUNK', dataType: oracleNumber(10) },
        { name: 'PCTVERSION', dataType: oracleNumber(10) },
        { name: 'RETENTION', dataType: oracleNumber(10) },
        { name: 'FREEPOOLS', dataType: oracleNumber(10) },
        { name: 'CACHE', dataType: oracleVarchar2(10) },
        { name: 'LOGGING', dataType: oracleVarchar2(7) },
        { name: 'ENCRYPT', dataType: oracleVarchar2(4) },
        { name: 'COMPRESSION', dataType: oracleVarchar2(6) },
        { name: 'DEDUPLICATION', dataType: oracleVarchar2(15) },
        { name: 'IN_ROW', dataType: oracleVarchar2(3) },
        { name: 'FORMAT', dataType: oracleVarchar2(15) },
        { name: 'PARTITIONED', dataType: oracleVarchar2(3) },
        { name: 'SECUREFILE', dataType: oracleVarchar2(3) },
        { name: 'SEGMENT_CREATED', dataType: oracleVarchar2(3) },
        { name: 'RETENTION_TYPE', dataType: oracleVarchar2(7) },
        { name: 'RETENTION_VALUE', dataType: oracleNumber(10) },
        { name: 'VALUE_BASED', dataType: oracleVarchar2(3) },
        { name: 'MAX_INLINE', dataType: oracleNumber(10) },
      ],
      rows,
    );
  },
});
