/**
 * DBA_SEQUENCES — every sequence in the database, derived from
 * `storage.getAllSequences()`. Mirrors the Oracle 19c column set.
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber } from '../../engine/catalog/DataType';
import { registerView } from './registry';
import { sequenceLastNumber } from '../sequences/SequenceRules';

registerView({
  name: 'DBA_SEQUENCES',
  comment: 'Sequences',
  query({ storage }) {
    return queryResult(
      [
        { name: 'SEQUENCE_OWNER', dataType: oracleVarchar2(128) },
        { name: 'SEQUENCE_NAME', dataType: oracleVarchar2(128) },
        { name: 'MIN_VALUE', dataType: oracleNumber(28) },
        { name: 'MAX_VALUE', dataType: oracleNumber(28) },
        { name: 'INCREMENT_BY', dataType: oracleNumber(28) },
        { name: 'CYCLE_FLAG', dataType: oracleVarchar2(1) },
        { name: 'ORDER_FLAG', dataType: oracleVarchar2(1) },
        { name: 'CACHE_SIZE', dataType: oracleNumber(28) },
        { name: 'LAST_NUMBER', dataType: oracleNumber(28) },
        { name: 'SCALE_FLAG', dataType: oracleVarchar2(1) },
        { name: 'EXTEND_FLAG', dataType: oracleVarchar2(1) },
        { name: 'SHARDED_FLAG', dataType: oracleVarchar2(1) },
        { name: 'SESSION_FLAG', dataType: oracleVarchar2(1) },
        { name: 'KEEP_VALUE', dataType: oracleVarchar2(1) },
      ],
      storage.getAllSequences().map(({ schema, sequence: s }) => [
        schema,
        s.name,
        s.minValue,
        s.maxValue,
        s.incrementBy,
        s.cycle ? 'Y' : 'N',
        s.order ? 'Y' : 'N',
        s.cache,
        sequenceLastNumber(s),
        'N', 'N', 'N', 'N', s.keep ? 'Y' : 'N',
      ]),
    );
  },
});
