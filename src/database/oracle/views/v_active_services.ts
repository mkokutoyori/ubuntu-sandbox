import { columnsOf, rowsOf } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { ACTIVE_SERVICE_COLUMNS, dynamicServiceRow, visibleServices } from './_serviceRows';

registerView({
  name: 'V$ACTIVE_SERVICES',
  comment: 'Active database services',
  query(ctx) {
    const services = visibleServices(ctx.instance.databaseServices.runningServices(), ctx);
    return queryResult(columnsOf(ACTIVE_SERVICE_COLUMNS), rowsOf(ACTIVE_SERVICE_COLUMNS, services.map(dynamicServiceRow)));
  },
});
