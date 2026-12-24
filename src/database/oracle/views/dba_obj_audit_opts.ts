import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { OBJECT_ACTION_COLUMNS } from '../security/audit/classic/AuditOptionCatalog';

const COLUMN_NAMES = ['ALT', 'AUD', 'COM', 'DEL', 'GRA', 'IND', 'INS', 'LOC', 'REN', 'SEL', 'UPD', 'EXE', 'CRE', 'REA', 'WRI', 'FBK'];
const COLUMN_OF_ACTION: ReadonlyMap<string, string> = new Map(OBJECT_ACTION_COLUMNS.map(c => [c.action, c.column]));

registerView({
  name: 'DBA_OBJ_AUDIT_OPTS',
  comment: 'Object audit options',
  query({ catalog }) {
    const byObject = new Map<string, { schema: string; object: string; cells: Record<string, string> }>();
    for (const o of catalog.getObjectAuditOptions()) {
      const column = COLUMN_OF_ACTION.get(o.action.toUpperCase());
      if (!column) continue;
      const key = `${o.schema}.${o.object}`;
      let entry = byObject.get(key);
      if (!entry) {
        entry = { schema: o.schema, object: o.object, cells: {} };
        for (const c of COLUMN_NAMES) entry.cells[c] = '-/-';
        byObject.set(key, entry);
      }
      entry.cells[column] = `${o.success}/${o.failure}`;
    }

    const rows = [...byObject.values()].map(e => [
      e.schema,
      e.object,
      catalog.resolveObjectType(e.schema, e.object),
      ...COLUMN_NAMES.map(c => e.cells[c]),
    ]);

    return queryResult(
      [
        col.str('OWNER', 128),
        col.str('OBJECT_NAME', 128),
        col.str('OBJECT_TYPE', 23),
        ...COLUMN_NAMES.map(name => col.str(name, 3)),
      ],
      rows
    );
  },
});
