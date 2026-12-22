import { columnsOf, rowsOf, type ColumnSpec } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { INTERNAL_PLAN } from '../resource/ResourceManager';

const COLUMNS: readonly ColumnSpec[] = [
  ['SID', 'num'], ['CURRENT_CONSUMER_GROUP_ID', 'num'], ['CURRENT_CONSUMER_GROUP', 'str', 32], ['ORIG_CONSUMER_GROUP_ID', 'num'],
  ['MAPPING_ATTRIBUTE', 'str', 32], ['MAPPED_CONSUMER_GROUP', 'str', 32], ['STATE', 'str', 32], ['ACTIVE', 'str', 5],
];

registerView({
  name: 'V$RSRC_SESSION_INFO',
  comment: 'Resource Manager session info',
  query({ instance, catalog, sessionSid }) {
    const rm = instance.resourceManager;
    const managed = rm.topPlan !== INTERNAL_PLAN;
    const sessions = catalog.getSecurityEngine()?.sessions.getAllSessions().filter(session => session.type === 'USER') ?? [];
    return queryResult(columnsOf(COLUMNS), rowsOf(COLUMNS, sessions.map(session => {
      const querying = session.sid === sessionSid;
      return {
        SID: session.sid, CURRENT_CONSUMER_GROUP_ID: rm.groupId(session.resourceConsumerGroup), CURRENT_CONSUMER_GROUP: session.resourceConsumerGroup,
        ORIG_CONSUMER_GROUP_ID: rm.groupId(session.resourceConsumerGroup), MAPPING_ATTRIBUTE: session.resourceMappingAttribute,
        MAPPED_CONSUMER_GROUP: session.mappedConsumerGroup,
        STATE: managed ? (querying ? 'RUNNING' : 'WAITING') : 'NOT MANAGED', ACTIVE: querying ? 'TRUE' : 'FALSE',
      };
    })));
  },
});
