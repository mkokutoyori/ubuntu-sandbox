/**
 * DBA_TRIGGERS — database triggers. No trigger store yet; Oracle 19c
 * column shape preserved so auditor scripts run unmodified.
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2 } from '../../engine/catalog/DataType';
import { registerView } from './registry';

function rowFlags(timing: string, row: boolean): string[] {
  const yes = (on: boolean): string => (on ? 'YES' : 'NO');
  return [yes(timing === 'BEFORE' && !row), yes(timing === 'BEFORE' && row), yes(timing === 'AFTER' && row), yes(timing === 'AFTER' && !row), yes(timing === 'INSTEAD OF')];
}

registerView({
  name: 'DBA_TRIGGERS',
  comment: 'Database triggers',
  query({ storage, instance }) {
    const triggers = storage.getAllTriggers?.() ?? [];
    const sysTriggers = instance.systemTriggers.list();
    return queryResult(
      [
        { name: 'OWNER', dataType: oracleVarchar2(30) },
        { name: 'TRIGGER_NAME', dataType: oracleVarchar2(30) },
        { name: 'TRIGGER_TYPE', dataType: oracleVarchar2(16) },
        { name: 'TRIGGERING_EVENT', dataType: oracleVarchar2(227) },
        { name: 'TABLE_OWNER', dataType: oracleVarchar2(30) },
        { name: 'BASE_OBJECT_TYPE', dataType: oracleVarchar2(16) },
        { name: 'TABLE_NAME', dataType: oracleVarchar2(30) },
        { name: 'COLUMN_NAME', dataType: oracleVarchar2(4000) },
        { name: 'REFERENCING_NAMES', dataType: oracleVarchar2(128) },
        { name: 'WHEN_CLAUSE', dataType: oracleVarchar2(4000) },
        { name: 'STATUS', dataType: oracleVarchar2(8) },
        { name: 'DESCRIPTION', dataType: oracleVarchar2(4000) },
        { name: 'ACTION_TYPE', dataType: oracleVarchar2(11) },
        { name: 'TRIGGER_BODY', dataType: oracleVarchar2(4000) },
        { name: 'CROSSEDITION', dataType: oracleVarchar2(7) },
        { name: 'BEFORE_STATEMENT', dataType: oracleVarchar2(3) },
        { name: 'BEFORE_ROW', dataType: oracleVarchar2(3) },
        { name: 'AFTER_ROW', dataType: oracleVarchar2(3) },
        { name: 'AFTER_STATEMENT', dataType: oracleVarchar2(3) },
        { name: 'INSTEAD_OF_ROW', dataType: oracleVarchar2(3) },
        { name: 'FIRE_ONCE', dataType: oracleVarchar2(3) },
        { name: 'APPLY_SERVER_ONLY', dataType: oracleVarchar2(3) },
      ],
      [
        ...triggers.map(t => [
          t.schema, t.name,
          t.timing === 'INSTEAD OF' ? 'INSTEAD OF' : `${t.timing} ${t.forEachRow ? 'EACH ROW' : 'STATEMENT'}`,
          t.events.join(' OR '),
          t.tableSchema, 'TABLE', t.tableName,
          null, 'REFERENCING NEW AS NEW OLD AS OLD', t.whenCondition ?? null,
          t.enabled ? 'ENABLED' : 'DISABLED',
          t.description ?? `${t.timing} ${t.events.join(' OR ')} ON ${t.tableSchema}.${t.tableName}`,
          'PL/SQL',
          t.body,
          'NO',
          ...rowFlags(t.timing, t.forEachRow),
          'YES', 'NO',
        ]),
        ...sysTriggers.map(s => [
          s.owner, s.name,
          `${s.timing} EVENT`,
          s.event,
          s.scopeSchema ?? '', s.scope,                       // TABLE_OWNER, BASE_OBJECT_TYPE
          s.scopeSchema ?? '',
          null, '', null,
          s.enabled ? 'ENABLED' : 'DISABLED',
          `${s.timing} ${s.event} ON ${s.scope === 'DATABASE' ? 'DATABASE' : `${s.scopeSchema}.SCHEMA`}`,
          'PL/SQL',
          s.body,
          'NO', 'NO', 'NO', 'NO', 'NO', 'NO', 'YES', 'NO',
        ]),
      ],
    );
  },
});
