import { columnsOf, rowsOf, type ColumnSpec } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

const BACKGROUND_GROUP = '_ORACLE_BACKGROUND_GROUP_';

const COLUMNS: readonly ColumnSpec[] = [['ID', 'num'], ['NAME', 'str', 32], ['ACTIVE_SESSIONS', 'num'], ['REQUESTS', 'num'], ['IDLE_SESSIONS_KILLED', 'num']];

registerView({
  name: 'V$RSRC_CONSUMER_GROUP',
  comment: 'Resource Manager consumer group runtime statistics',
  query({ instance, catalog }) {
    const rm = instance.resourceManager;
    const sessions = catalog.getSecurityEngine()?.sessions.getAllSessions().filter(session => session.type === 'USER') ?? [];
    const groups = [...new Set(rm.catalog.directives.filter(directive => directive.type === 'CONSUMER_GROUP' && rm.catalog.planTreeIncludes(rm.topPlan, directive.groupOrSubplan)).map(directive => directive.groupOrSubplan))];
    const background = instance.getBackgroundProcesses().length;
    const rows = [
      ...groups.map(name => ({
        ID: rm.groupId(name), NAME: name, ACTIVE_SESSIONS: sessions.filter(session => session.resourceConsumerGroup === name).length,
        REQUESTS: rm.requestsOf(name), IDLE_SESSIONS_KILLED: rm.idleSessionsKilledIn(name),
      })),
      { ID: 0, NAME: BACKGROUND_GROUP, ACTIVE_SESSIONS: background, REQUESTS: background, IDLE_SESSIONS_KILLED: 0 },
    ].sort((a, b) => (a.NAME < b.NAME ? -1 : a.NAME > b.NAME ? 1 : 0));
    return queryResult(columnsOf(COLUMNS), rowsOf(COLUMNS, rows));
  },
});
