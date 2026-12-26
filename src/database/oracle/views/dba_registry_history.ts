import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { oracleTimestamp } from '../../engine/catalog/DataType';
import { RELEASE_UPDATE } from '../patching/HomeInventory';
import { registerView } from './registry';

registerView({
  name: 'DBA_REGISTRY_HISTORY',
  comment: 'Database install / patch / upgrade history',
  query({ instance }) {
    return queryResult(
      [
        { name: 'ACTION_TIME', dataType: oracleTimestamp(6) }, col.str('ACTION', 30), col.str('NAMESPACE', 30), col.str('VERSION', 30),
        col.num('ID'), col.str('COMMENTS', 255), col.str('BUNDLE_SERIES', 30),
      ],
      [
        [null, 'BOOTSTRAP', 'DATAPATCH', '19', null, RELEASE_UPDATE.buildLabel, null],
        [instance.createdAt.toISOString(), 'RU_APPLY', 'SERVER', '19.0.0.0.0', null, `Patch applied on ${RELEASE_UPDATE.version}: Release_Update - ${RELEASE_UPDATE.build}`, null],
      ],
    );
  },
});
