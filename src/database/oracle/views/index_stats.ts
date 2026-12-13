import { col } from './_columns';
import { oracleNumber } from '../../engine/catalog/DataType';

const num = (name: string) => ({ name, dataType: oracleNumber() });
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

const COLUMNS = [
  num('HEIGHT'), num('BLOCKS'), col.str('NAME', 128), col.str('PARTITION_NAME', 128), num('LF_ROWS'), num('LF_BLKS'),
  num('LF_ROWS_LEN'), num('LF_BLK_LEN'), num('BR_ROWS'), num('BR_BLKS'), num('BR_ROWS_LEN'), num('BR_BLK_LEN'),
  num('DEL_LF_ROWS'), num('DEL_LF_ROWS_LEN'), num('DISTINCT_KEYS'), num('MOST_REPEATED_KEY'), num('BTREE_SPACE'),
  num('USED_SPACE'), num('PCT_USED'), num('ROWS_PER_KEY'), num('BLKS_GETS_PER_ACCESS'), num('PRE_ROWS'),
  num('PRE_ROWS_LEN'), num('OPT_CMPR_COUNT'), num('OPT_CMPR_PCTSAVE'), num('DEL_LF_CMP_ROWS'), num('PRG_LF_CMP_ROWS'),
  num('LF_CMP_ROWS'), num('LF_CMP_ROWS_LEN'), num('LF_UNCMP_ROWS'), num('LF_UNCMP_ROWS_LEN'), num('LF_SUF_ROWS_LEN'),
  num('LF_CMP_ROWS_UNCMP_LEN'), num('LF_CMP_RECMP_COUNT'), num('LF_CMP_LOCK_VEC_LEN'), num('LF_CMP_BLKS'), num('LF_UNCMP_BLKS'),
];

registerView({
  name: 'INDEX_STATS',
  comment: 'Statistics of the index last validated by this session',
  query({ instance, sessionSid }) {
    const v = instance.indexValidations.get(sessionSid ?? 0);
    if (v === undefined) return queryResult(COLUMNS, []);
    const known = [
      v.height, v.blocks, v.name, null, v.leafRows, v.leafBlocks, v.leafRowsLength, 7996, v.branchRows, v.branchBlocks, v.branchRowsLength, 8028,
      0, 0, v.distinctKeys, v.mostRepeatedKey, v.btreeSpace, v.usedSpace, v.percentUsed, v.rowsPerKey, v.blockGetsPerAccess, 0, 0, 0, 0,
    ];
    return queryResult(COLUMNS, [[...known, ...new Array<number>(COLUMNS.length - known.length).fill(0)]]);
  },
});
