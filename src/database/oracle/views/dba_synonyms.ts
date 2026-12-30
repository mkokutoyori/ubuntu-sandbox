/**
 * DBA_SYNONYMS — synonyms, from real storage.
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleNumber, oracleVarchar2 } from '../../engine/catalog/DataType';
import { registerView } from './registry';

const SUPPLIED_ORIGIN = 0;
const LOCAL_ORIGIN = 1;

registerView({
  name: 'DBA_SYNONYMS',
  comment: 'Synonyms',
  query({ storage, catalog }) {
    return queryResult(
      [
        { name: 'OWNER', dataType: oracleVarchar2(30) },
        { name: 'SYNONYM_NAME', dataType: oracleVarchar2(30) },
        { name: 'TABLE_OWNER', dataType: oracleVarchar2(30) },
        { name: 'TABLE_NAME', dataType: oracleVarchar2(30) },
        { name: 'DB_LINK', dataType: oracleVarchar2(128) },
        { name: 'ORIGIN_CON_ID', dataType: oracleNumber(10) },
      ],
      [
        ...catalog.suppliedSynonyms().map(s => ['PUBLIC', s.name, s.tableOwner, s.tableName, null, SUPPLIED_ORIGIN]),
        ...storage.getAllSynonyms().map(s => [s.owner, s.name, s.tableOwner, s.tableName, s.dbLink ?? null, LOCAL_ORIGIN]),
      ],
    );
  },
});
