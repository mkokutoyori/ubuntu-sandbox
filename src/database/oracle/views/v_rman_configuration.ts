import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

const WHOLE_CONTAINER_DATABASE = 0;

registerView({
  name: 'V$RMAN_CONFIGURATION',
  comment: 'RMAN configuration parameters stored in the control file',
  query({ instance }) {
    return queryResult(
      [
        col.num('CONF#'),
        col.str('NAME', 65),
        col.str('VALUE', 1025),
        col.num('CON_ID'),
      ],
      instance.rmanConfiguration().records.map(record => [record.conf, record.name, record.value, WHOLE_CONTAINER_DATABASE]),
    );
  },
});
