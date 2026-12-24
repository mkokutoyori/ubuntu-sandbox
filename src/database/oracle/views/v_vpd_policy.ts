import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'V$VPD_POLICY',
  comment: 'Row-level security predicates applied to cached cursors',
  query() {
    return queryResult(
      [
        col.str('ADDRESS', 16), col.str('PARADDR', 16), col.num('SQL_HASH'), col.str('SQL_ID', 13), col.num('CHILD_NUMBER'),
        col.str('OBJECT_OWNER', 128), col.str('OBJECT_NAME', 128), col.str('POLICY_GROUP', 128), col.str('POLICY', 128),
        col.str('POLICY_FUNCTION_OWNER', 128), col.str('PREDICATE', 4000), col.num('CON_ID'),
      ],
      [],
    );
  },
});
