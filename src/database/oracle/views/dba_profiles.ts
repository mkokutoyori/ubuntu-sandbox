/**
 * DBA_PROFILES — resource/password profile limits.
 *
 * Authoritative source is the SecurityEngine ProfileManager; a legacy
 * fallback synthesises the standard limits from the catalog's custom
 * profile overrides when no SecurityEngine is wired.
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2 } from '../../engine/catalog/DataType';
import { registerView } from './registry';
import { DAY_RESOURCES, profileLimitNumber } from '../security/ProfileLimitValidator';

const DISPLAYED_DAY_FRACTION = 10000;

function displayedLimit(resource: string, limit: string): string {
  const days = DAY_RESOURCES.has(resource) ? profileLimitNumber(limit) : NaN;
  return Number.isFinite(days) ? String(Math.trunc(days * DISPLAYED_DAY_FRACTION) / DISPLAYED_DAY_FRACTION).replace(/^0\./, '.') : limit;
}

registerView({
  name: 'DBA_PROFILES',
  comment: 'Resource limit profiles',
  query({ catalog }) {
    const cols = [
      { name: 'PROFILE', dataType: oracleVarchar2(128) },
      { name: 'RESOURCE_NAME', dataType: oracleVarchar2(32) },
      { name: 'RESOURCE_TYPE', dataType: oracleVarchar2(8) },
      { name: 'LIMIT', dataType: oracleVarchar2(128) },
      { name: 'COMMON', dataType: oracleVarchar2(3) },
      { name: 'INHERITED', dataType: oracleVarchar2(3) },
      { name: 'IMPLICIT', dataType: oracleVarchar2(3) },
      { name: 'ORACLE_MAINTAINED', dataType: oracleVarchar2(3) },
      { name: 'MANDATORY', dataType: oracleVarchar2(3) },
      { name: 'APPLICATION', dataType: oracleVarchar2(3) },
    ];
    const maintained = (profile: string): string => (profile === 'DEFAULT' || profile.startsWith('ORA_') ? 'YES' : 'NO');
    const profileRows = catalog.getSecurityEngine()?.profiles.getAllProfileRows() ?? [];
    return queryResult(cols, profileRows.map(r => [r.profile, r.resourceName, r.resourceType, displayedLimit(r.resourceName, r.limit), 'NO', 'NO', 'NO', maintained(r.profile), 'NO', 'NO']));
  },
});
