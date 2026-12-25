import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { oracleTimestamp } from '../../engine/catalog/DataType';
import { renderDateFormat } from '../functions/dateFormatModel';
import { RELEASE_UPDATE, SQLPATCH_LOGS } from '../patching/HomeInventory';
import { registerView } from './registry';

const { patch, version, build } = RELEASE_UPDATE;

const DESCRIPTOR = `<?xml version="1.0" encoding="US-ASCII"?>
<sqlPatch ID="${patch.id}" uniquePatchID="${patch.uniqueId}" applicationPatch="NO" jvm="NO" startupMode="normal" estimatedApplyTime="5" estimatedRollbackTime="5" buildTimestamp="${build}" buildDescription="Release_Update" patchType="RU" featureVersion="19" ruVersion="${version}">
  <patchDescription>${patch.description}</patchDescription>
  <!-- All components contained in this patch -->
  <components>
    <component sequence="1">CATALOG</component>
    <component sequence="2">CATPROC</component>
    <component sequence="3">ORDIM</component>
    <component sequence="4">XDB</component>
  </components>
</sqlPatch>
`;

const time = (name: string) => ({ name, dataType: oracleTimestamp(6) });

registerView({
  name: 'DBA_REGISTRY_SQLPATCH',
  comment: 'SQL patches applied by datapatch',
  query({ instance }) {
    const at = instance.createdAt;
    const log = (action: string): string => `${SQLPATCH_LOGS}/${patch.id}/${patch.uniqueId}/${patch.id}_${action}_${instance.config.sid}_${renderDateFormat(at, 'YYYYMonDD_HH24_MI_SS')}.log`;
    return queryResult(
      [
        col.num('INSTALL_ID'), col.num('PATCH_ID'), col.num('PATCH_UID'), col.str('PATCH_TYPE', 10), col.str('ACTION', 15), col.str('STATUS', 25),
        time('ACTION_TIME'), col.str('DESCRIPTION', 100), col.str('LOGFILE', 500), col.str('RU_LOGFILE', 500), col.str('FLAGS', 10),
        col.clob('PATCH_DESCRIPTOR'), col.clob('PATCH_DIRECTORY'), col.str('SOURCE_VERSION', 15), col.str('SOURCE_BUILD_DESCRIPTION', 80),
        time('SOURCE_BUILD_TIMESTAMP'), col.str('TARGET_VERSION', 15), col.str('TARGET_BUILD_DESCRIPTION', 80), time('TARGET_BUILD_TIMESTAMP'),
      ],
      [[
        1, patch.id, patch.uniqueId, 'RU', 'APPLY', 'SUCCESS', at.toISOString(), patch.description, log('apply'), log('ru_apply'), 'N',
        DESCRIPTOR, null, RELEASE_UPDATE.sourceVersion, RELEASE_UPDATE.sourceDescription, null, version, 'Release_Update', '2019-04-10T12:27:20.000Z',
      ]],
    );
  },
});
