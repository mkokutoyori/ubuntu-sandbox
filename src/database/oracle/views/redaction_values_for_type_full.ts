import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

const FULL_REDACTION_DATE = '2001-01-01T00:00:00.000Z';
const FULL_REDACTION_TIMESTAMP = '2001-01-01T01:00:00.000Z';

registerView({
  name: 'REDACTION_VALUES_FOR_TYPE_FULL',
  comment: 'Per-data-type FULL-redaction constants',
  query() {
    return queryResult(
      [
        col.num('NUMBER_VALUE'), col.num('BINARY_FLOAT_VALUE'), col.num('BINARY_DOUBLE_VALUE'),
        col.str('CHAR_VALUE', 1), col.str('VARCHAR_VALUE', 1), col.str('NCHAR_VALUE', 1), col.str('NVARCHAR_VALUE', 1),
        col.date('DATE_VALUE'), col.date('TIMESTAMP_VALUE'), col.date('TIMESTAMP_WITH_TIME_ZONE_VALUE'),
        col.str('BLOB_VALUE', 4000), col.str('CLOB_VALUE', 4000), col.str('NCLOB_VALUE', 4000),
      ],
      [[0, 0, 0, ' ', ' ', ' ', ' ', FULL_REDACTION_DATE, FULL_REDACTION_TIMESTAMP, FULL_REDACTION_TIMESTAMP, '5B72656461637465645D', '[redacted]', '[redacted]']],
    );
  },
});
