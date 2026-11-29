import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

const COLUMNS = [
  col.str('OBJECT_SCHEMA', 128), col.str('OBJECT_NAME', 128), col.str('POLICY_OWNER', 128), col.str('POLICY_NAME', 128),
  col.str('POLICY_TEXT', 4000), col.str('POLICY_COLUMN', 128), col.str('PF_SCHEMA', 128), col.str('PF_PACKAGE', 128),
  col.str('PF_FUNCTION', 128), col.str('ENABLED', 3), col.str('SEL', 3), col.str('INS', 3), col.str('UPD', 3),
  col.str('DEL', 3), col.str('AUDIT_TRAIL', 12), col.str('POLICY_COLUMN_OPTIONS', 11), col.str('COMMON', 3), col.str('INHERITED', 3),
];

registerView({
  name: 'DBA_AUDIT_POLICIES',
  comment: 'Fine-grained audit policies',
  query({ catalog }) {
    return queryResult(COLUMNS, catalog.getFgaPolicies().map(p => {
      const module = p.handlerModule ?? null;
      const dot = module?.lastIndexOf('.') ?? -1;
      return [
        p.objectSchema, p.objectName, p.policyOwner, p.policyName, p.policyText === '' ? null : p.policyText,
        p.columns && p.columns.length > 0 ? p.columns.join(',') : null,
        p.handlerSchema ?? null,
        module !== null && dot > 0 ? module.slice(0, dot) : null,
        module !== null ? (dot > 0 ? module.slice(dot + 1) : module) : null,
        p.enabled ? 'YES' : 'NO', p.select ? 'YES' : 'NO', p.insert ? 'YES' : 'NO', p.update ? 'YES' : 'NO',
        p.delete ? 'YES' : 'NO', p.auditTrail ?? 'DB', p.columnOptions ?? 'ANY_COLUMNS', 'NO', 'NO',
      ];
    }));
  },
});
