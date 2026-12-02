import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'DBA_CONTEXT',
  comment: 'Registered application contexts',
  query() {
    return queryResult(
      [
        col.str('NAMESPACE', 128),
        col.str('SCHEMA', 128),
        col.str('PACKAGE', 128),
        col.str('TYPE', 22),
        col.num('ORIGIN_CON_ID'),
        col.str('TRACKING', 3),
      ],
      [
        ['AUTOSTATSCTX', 'SYS', 'DBMS_STATS', 'ACCESSED GLOBALLY', 0, 'YES'],
        ['DBFS_CONTEXT', 'SYS', 'DBMS_DBFS_CONTENT_ADMIN', 'ACCESSED GLOBALLY', 0, 'YES'],
        ['DBMS_AI_GRAPHRAG_CTX', 'SYS', 'DBMS_AI_GRAPHRAG', 'ACCESSED LOCALLY', 0, 'YES'],
        ['DBMS_KAFKA$CONTEXT', 'SYS', 'DBMS_KAFKA_UTL', 'ACCESSED LOCALLY', 0, 'YES'],
        ['DBMS_KAFKA_INT$CONTEXT', 'SYS', 'DBMS_KAFKA_INT', 'ACCESSED LOCALLY', 0, 'YES'],
        ['DR$APPCTX', 'CTXSYS', 'DRIXMD', 'ACCESSED LOCALLY', 0, 'YES'],
      ],
    );
  },
});
