import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'DBA_TAB_STAT_PREFS',
  comment: 'Statistics preferences for tables',
  query({ storage, instance, catalog }) {
    const recycled = new Map(catalog.getRecyclebin().map(entry => [entry.objectName.toUpperCase(), entry.objectName]));
    const preferences = instance.statistics?.preferences.ofTables().filter(({ owner, table }) => recycled.has(table) || storage.getTableMeta(owner, table) !== undefined) ?? [];
    return queryResult(
      [col.str('OWNER', 128), col.str('TABLE_NAME', 128), col.str('PREFERENCE_NAME', 30), col.str('PREFERENCE_VALUE', 4000)],
      preferences.map(({ owner, table, name, value }) => [owner, recycled.get(table) ?? table, name, value]),
    );
  },
});
