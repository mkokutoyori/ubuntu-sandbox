import { columnsOf, rowsOf } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { DICTIONARY_SERVICE_COLUMNS, containerServices, dictionaryServiceRow } from './_serviceRows';

registerView({
  name: 'DBA_SERVICES',
  comment: 'Database services',
  query(ctx) {
    const services = containerServices(ctx.instance.databaseServices.dictionaryServices(), ctx);
    return queryResult(columnsOf(DICTIONARY_SERVICE_COLUMNS), rowsOf(DICTIONARY_SERVICE_COLUMNS, services.map(dictionaryServiceRow)));
  },
});
