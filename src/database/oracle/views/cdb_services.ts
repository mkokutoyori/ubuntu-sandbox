import { columnsOf, rowsOf } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { CONTAINER_SERVICE_COLUMNS, dictionaryServiceRow, visibleServices } from './_serviceRows';

registerView({
  name: 'CDB_SERVICES',
  comment: 'Database services in all containers',
  query(ctx) {
    const open = (conId: number): boolean => {
      const pdb = ctx.instance.multitenant.findByConId(conId);
      return pdb === undefined || pdb.openMode !== 'MOUNTED';
    };
    const services = visibleServices(ctx.instance.databaseServices.dictionaryServices(), ctx).filter(s => open(s.containerId));
    return queryResult(columnsOf(CONTAINER_SERVICE_COLUMNS), rowsOf(CONTAINER_SERVICE_COLUMNS, services.map(dictionaryServiceRow)));
  },
});
