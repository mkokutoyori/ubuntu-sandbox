import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import type { ExternalDriver } from '../external/ExternalDefinition';
import { registerView } from './registry';

const PROJECTING_REFERENCED_ONLY: ReadonlySet<ExternalDriver> = new Set(['ORACLE_BIGDATA', 'ORACLE_HIVE']);

registerView({
  name: 'DBA_EXTERNAL_TABLES',
  comment: 'Description of the external tables accessible to the DBA',
  query({ storage }) {
    return queryResult(
      [
        col.str('OWNER', 128), col.str('TABLE_NAME', 128), col.char('TYPE_OWNER', 3), col.str('TYPE_NAME', 128), col.char('DEFAULT_DIRECTORY_OWNER', 3), col.str('DEFAULT_DIRECTORY_NAME', 128),
        col.str('REJECT_LIMIT', 40), col.str('ACCESS_TYPE', 7), col.clob('ACCESS_PARAMETERS'), col.str('PROPERTY', 10), col.str('INMEMORY', 8), col.str('INMEMORY_COMPRESSION', 17),
      ],
      storage.getAllTables().flatMap(({ schema, name, external }) => (external === undefined ? [] : [[
        schema, name, 'SYS', external.driver, 'SYS', external.defaultDirectory, String(external.rejectLimit), 'CLOB', external.accessParameters, PROJECTING_REFERENCED_ONLY.has(external.driver) ? 'REFERENCED' : 'ALL', 'DISABLED', null,
      ]])),
    );
  },
});
