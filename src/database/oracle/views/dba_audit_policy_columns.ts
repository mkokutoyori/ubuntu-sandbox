import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'DBA_AUDIT_POLICY_COLUMNS',
  comment: 'Columns of the fine-grained audit policies',
  query({ catalog }) {
    const rows: (string | null)[][] = [];
    for (const p of catalog.getFgaPolicies()) {
      for (const column of p.columns ?? []) rows.push([p.objectSchema, p.objectName, p.policyName, column]);
    }
    return queryResult([col.str('OBJECT_SCHEMA', 128), col.str('OBJECT_NAME', 128), col.str('POLICY_NAME', 128), col.str('POLICY_COLUMN', 128)], rows);
  },
});
