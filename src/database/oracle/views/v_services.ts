import { columnsOf, rowsOf } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { KNOWN_SERVICE_COLUMNS, dynamicServiceRow, visibleServices } from './_serviceRows';

registerView({
  name: 'V$SERVICES',
  comment: 'Database services known to the instance',
  query(ctx) {
    const services = visibleServices(ctx.instance.databaseServices.knownServices(), ctx);
    return queryResult(columnsOf(KNOWN_SERVICE_COLUMNS), rowsOf(KNOWN_SERVICE_COLUMNS, services.map(dynamicServiceRow)));
  },
});
