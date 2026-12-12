/**
 * DBA_TS_QUOTAS — tablespace quotas per user, from the SecurityEngine
 * QuotaManager (real allocations, not synthesised).
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber } from '../../engine/catalog/DataType';
import { registerView } from './registry';
import { quotaBytesUsed } from '../storage/SegmentCatalog';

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
    const blockSize = 8192;
    return queryResult(cols, engine.quotas.getAllQuotas().map(q => {
      const maxBytes = q.maxBytes === -1 ? -1 : q.maxBytes;
      const used = quotaBytesUsed(storage, q.username, q.tablespace);
      return [
        q.tablespace, q.username, used, maxBytes,
        Math.ceil(used / blockSize),
        maxBytes === -1 ? -1 : Math.ceil(maxBytes / blockSize),
        'NO',
      ];
    }));
  },
});
