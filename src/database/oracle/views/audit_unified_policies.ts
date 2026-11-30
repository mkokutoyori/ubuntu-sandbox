import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

const COMPONENT_OPTION_TYPE: Readonly<Record<string, string>> = {
  Datapump: 'DATAPUMP ACTION', 'Direct path API': 'DIRECT LOAD ACTION', 'Label Security': 'OLS_ACTION',
  XS: 'XS ACTION', 'Database Vault': 'DV ACTION', Protocol: 'STANDARD ACTION',
};

registerView({
  name: 'AUDIT_UNIFIED_POLICIES',
  comment: 'Unified audit policies',
  query({ catalog }) {
    const rows: (string | number | null)[][] = [];
    for (const policy of catalog.unifiedPolicies.list()) {
      const common = (option: string, type: string, schema: string | null, name: string | null, objectType: string | null): (string | number | null)[] => [
        policy.name, policy.condition, policy.evaluation ?? 'NONE', option, type, schema, name, objectType,
        'NO', 'NO', policy.onlyToplevel ? 'YES' : 'NO', policy.oracleSupplied ? 'YES' : 'NO', 'NO', null,
      ];
      for (const privilege of policy.privileges) rows.push(common(privilege, 'SYSTEM PRIVILEGE', null, null, null));
      for (const action of policy.standardActions) rows.push(common(action, 'STANDARD ACTION', null, null, null));
      for (const o of policy.objectActions) rows.push(common(o.action, 'OBJECT ACTION', o.objectSchema, o.objectName, o.objectType));
      for (const c of policy.componentActions) {
        rows.push(common(c.action, COMPONENT_OPTION_TYPE[c.component] ?? 'STANDARD ACTION', null, null, null));
      }
      for (const role of policy.roles) rows.push(common(role, 'ROLE PRIVILEGE', null, null, null));
    }
    return queryResult(
      [
        col.str('POLICY_NAME', 128), col.str('AUDIT_CONDITION', 4000), col.str('CONDITION_EVAL_OPT', 9),
        col.str('AUDIT_OPTION', 128), col.str('AUDIT_OPTION_TYPE', 18), col.str('OBJECT_SCHEMA', 128),
        col.str('OBJECT_NAME', 128), col.str('OBJECT_TYPE', 23), col.str('COMMON', 3), col.str('INHERITED', 3),
        col.str('AUDIT_ONLY_TOPLEVEL', 3), col.str('ORACLE_SUPPLIED', 3), col.str('PROTECTED', 3), col.str('COLUMN_NAME', 128),
      ],
      rows,
    );
  },
});
