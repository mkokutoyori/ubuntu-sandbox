import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'DBA_EXTERNAL_LOCATIONS',
  comment: 'Description of the external tables locations accessible to the DBA',
  query({ storage }) {
    return queryResult(
      [col.str('OWNER', 128), col.str('TABLE_NAME', 128), col.str('LOCATION', 4000), col.char('DIRECTORY_OWNER', 3), col.str('DIRECTORY_NAME', 128)],
      storage.getAllTables().flatMap(({ schema, name, external }) => (external?.locations ?? []).map(({ directory, file }) => [schema, name, file, 'SYS', directory ?? external!.defaultDirectory])),
    );
  },
});
