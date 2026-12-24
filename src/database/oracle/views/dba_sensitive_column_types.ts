import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'DBA_SENSITIVE_COLUMN_TYPES',
  comment: 'Catalogue of TSDP sensitive types',
  query() {
    return queryResult(
      [
        col.str('NAME', 128),
        col.str('USER_COMMENT', 4000),
        col.str('SOURCE_NAME', 128),
        col.str('SOURCE_TYPE', 3),
      ],
      [],
    );
  },
});
