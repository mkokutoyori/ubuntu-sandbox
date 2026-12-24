import { SEQUENCE_CEILING_TEXT } from '../sequences/SequenceRules';
import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';


registerView({
  name: 'DBA_TAB_IDENTITY_COLS',
  comment: 'Identity columns of all tables',
  query({ storage }) {
    const rows: (string | number | null)[][] = [];
    for (const table of storage.getAllTables()) {
      for (const column of table.columns) {
        if (!column.identity) continue;
        const sequence = storage.getSequence(table.schema, column.identity.sequence);
        const flag = (value: boolean | undefined): string => (value ? 'Y' : 'N');
        const maxValue = sequence && sequence.maxValue < Number.MAX_SAFE_INTEGER ? String(sequence.maxValue) : SEQUENCE_CEILING_TEXT;
        const options = `START WITH: ${sequence?.startWith ?? 1}, INCREMENT BY: ${sequence?.incrementBy ?? 1}, MAX_VALUE: ${maxValue}, MIN_VALUE: ${sequence?.minValue ?? 1}, CYCLE_FLAG: ${flag(sequence?.cycle)}, CACHE_SIZE: ${sequence?.cache ?? 20}, ORDER_FLAG: ${flag(sequence?.order)}, SCALE_FLAG: N, EXTEND_FLAG: N, SESSION_FLAG: N, KEEP_VALUE: N`;
        rows.push([table.schema, table.name, column.name, column.identity.always ? 'ALWAYS' : 'BY DEFAULT', column.identity.sequence, options]);
      }
    }
    return queryResult(
      [col.str('OWNER', 128), col.str('TABLE_NAME', 128), col.str('COLUMN_NAME', 128), col.str('GENERATION_TYPE', 10), col.str('SEQUENCE_NAME', 128), col.str('IDENTITY_OPTIONS', 298)],
      rows,
    );
  },
});
