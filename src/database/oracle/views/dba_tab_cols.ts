import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { rowConverter } from './constantRows';
import { registerView } from './registry';
import { relationColumnRecords, TAB_COLUMN_NAMES, type TableColumnRecord } from './dba_tab_columns';

const TAB_COLS_LAYOUT: readonly string[] = [
  'OWNER', 'TABLE_NAME', 'COLUMN_NAME', 'DATA_TYPE', 'DATA_TYPE_MOD', 'DATA_TYPE_OWNER', 'DATA_LENGTH', 'DATA_PRECISION', 'DATA_SCALE', 'NULLABLE', 'COLUMN_ID', 'DEFAULT_LENGTH', 'DATA_DEFAULT', 'DATA_DEFAULT_VC',
  'NUM_DISTINCT', 'LOW_VALUE', 'HIGH_VALUE', 'DENSITY', 'NUM_NULLS', 'NUM_BUCKETS', 'LAST_ANALYZED', 'SAMPLE_SIZE', 'CHARACTER_SET_NAME', 'CHAR_COL_DECL_LENGTH', 'GLOBAL_STATS', 'USER_STATS', 'AVG_COL_LEN',
  'CHAR_LENGTH', 'CHAR_USED', 'V80_FMT_IMAGE', 'DATA_UPGRADED', 'HIDDEN_COLUMN', 'VIRTUAL_COLUMN', 'SEGMENT_COLUMN_ID', 'INTERNAL_COLUMN_ID', 'HISTOGRAM', 'QUALIFIED_COL_NAME', 'USER_GENERATED', 'DEFAULT_ON_NULL',
  'DEFAULT_ON_NULL_UPD', 'RESERVABLE_COLUMN', 'IDENTITY_COLUMN', 'SENSITIVE_COLUMN', 'EVALUATION_EDITION', 'UNUSABLE_BEFORE', 'UNUSABLE_BEGINNING', 'COLLATION', 'COLLATED_COLUMN_ID', 'DOMAIN_OWNER', 'DOMAIN_NAME',
  'DOMAIN_COLUMN_NAME', 'DOMAIN_ASSOCIATION_ID', 'JSON_MODIFIER', 'VECTOR_INFO',
];

const NUMBER_COLUMNS: ReadonlySet<string> = new Set(['DATA_LENGTH', 'DATA_PRECISION', 'DATA_SCALE', 'COLUMN_ID', 'DEFAULT_LENGTH', 'NUM_DISTINCT', 'DENSITY', 'NUM_NULLS', 'NUM_BUCKETS', 'SAMPLE_SIZE', 'CHAR_COL_DECL_LENGTH', 'AVG_COL_LEN', 'CHAR_LENGTH', 'SEGMENT_COLUMN_ID', 'INTERNAL_COLUMN_ID', 'COLLATED_COLUMN_ID', 'DOMAIN_ASSOCIATION_ID']);
const DATE_COLUMNS: ReadonlySet<string> = new Set(['LAST_ANALYZED']);

type Row = TableColumnRecord['cells'];

export function nestedColumnRows(records: readonly TableColumnRecord[]): Row[] {
  return records.map(layOut);
}

function layOut(record: TableColumnRecord): Row {
  return TAB_COLS_LAYOUT.map(name => {
    switch (name) {
      case 'HIDDEN_COLUMN': return record.invisible ? 'YES' : 'NO';
      case 'VIRTUAL_COLUMN': return record.virtual ? 'YES' : 'NO';
      case 'SEGMENT_COLUMN_ID': return record.segmentColumnId;
      case 'INTERNAL_COLUMN_ID': return record.internalColumnId;
      case 'QUALIFIED_COL_NAME': return record.qualifiedName ?? String(record.cells[2]);
      case 'USER_GENERATED': return record.generated ? 'NO' : 'YES';
      case 'COLLATED_COLUMN_ID': return null;
      default: return record.cells[TAB_COLUMN_NAMES.indexOf(name)] ?? null;
    }
  });
}

export const TAB_COLS_COLUMNS = TAB_COLS_LAYOUT.map(name => (name === 'DATA_DEFAULT' ? col.long(name) : NUMBER_COLUMNS.has(name) ? col.num(name) : DATE_COLUMNS.has(name) ? col.date(name) : col.str(name, name === 'DATA_DEFAULT' || name === 'QUALIFIED_COL_NAME' || name === 'DATA_DEFAULT_VC' ? 4000 : name === 'LOW_VALUE' || name === 'HIGH_VALUE' ? 2000 : 128)));

registerView({
  name: 'DBA_TAB_COLS',
  comment: 'Table columns including hidden / invisible / system-generated',
  query({ storage, catalog, instance, onlyOwner }) {
    const rows = relationColumnRecords(storage, catalog, instance.types, instance.statistics, onlyOwner).map(record => rowConverter('DBA_TAB_COLS', () => layOut(record))(record.cells));
    return queryResult(
      TAB_COLS_COLUMNS,
      rows,
    );
  },
});
