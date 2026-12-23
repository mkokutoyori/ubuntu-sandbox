/**
 * DBA_TS_QUOTAS — tablespace quotas per user, from the SecurityEngine
 * QuotaManager (real allocations, not synthesised).
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber } from '../../engine/catalog/DataType';
import { registerView } from './registry';
import { quotaRows } from '../storage/SegmentCatalog';

registerView({
  name: 'DBA_TS_QUOTAS',
  comment: 'Tablespace quotas',
  query({ catalog, storage }) {
    const cols = [
      { name: 'TABLESPACE_NAME', dataType: oracleVarchar2(30) },
      { name: 'USERNAME', dataType: oracleVarchar2(128) },
      { name: 'BYTES', dataType: oracleNumber() },
      { name: 'MAX_BYTES', dataType: oracleNumber() },
      { name: 'BLOCKS', dataType: oracleNumber() },
      { name: 'MAX_BLOCKS', dataType: oracleNumber() },
      { name: 'DROPPED', dataType: oracleVarchar2(3) },
    ];
    const engine = catalog.getSecurityEngine();
    if (!engine) return queryResult(cols, []);
    return queryResult(cols, quotaRows(storage, engine.quotas.getAllQuotas(), catalog.recycledSegments())
      .map(({ username, cells: [tablespace, ...rest] }) => [tablespace, username, ...rest]));
  },
});
