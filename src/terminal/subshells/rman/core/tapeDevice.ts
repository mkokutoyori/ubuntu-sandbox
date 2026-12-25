import type { Result } from './Result';
import { err } from './Result';
import type { RmanError } from './RmanError';
import type { IRmanOracleContext } from '../integration/IRmanOracleContext';
import type { IRetentionPolicy } from '../policy/IRetentionPolicy';
import type { RmanConfig } from '../session/RmanConfig';
import { ORACLE_ERRORS, oracleError, osAdditionalInformation } from '@/database/oracle/OracleConfig';
import { TAPE } from './configurationLines';
import { onTape } from './backupChoice';
import { formatFailureTime, rmanWall } from './pureUtils';
import { retentionPolicyLines, RMAN_ERRORS, rmanMessage, rmanStackAfter } from './RmanMessages';

const BACKUP_MAINTENANCE = /^(?:(CROSSCHECK) BACKUP|(DELETE) (?:NOPROMPT )?(?:EXPIRED )?(?:NOPROMPT )?(?:BACKUP|OBSOLETE)|CHANGE BACKUP.* (CROSSCHECK|VALIDATE|DELETE|AVAILABLE)$)/i;

const TAPE_LIBRARY = /SBT_LIBRARY=/i;
const channelOptionsOf = (config: RmanConfig): string => config.snapshot().tapeSettings.channelOptions.map(([, options]) => options).join(' ');
const usesTape = (config: RmanConfig): boolean => config.snapshot().tapeDevice !== null || channelOptionsOf(config) !== '';

function tapeFailure(config: RmanConfig | undefined): string[] {
  if (config === undefined || !usesTape(config)) return [RMAN_ERRORS.RMAN_06471];
  return [oracleError(ORACLE_ERRORS.ORA_19554, TAPE, ''), ORACLE_ERRORS.ORA_27211, osAdditionalInformation(TAPE_LIBRARY.test(channelOptionsOf(config)) ? 4160 : 2)];
}

export function tapeMaintenanceRefusal(statement: string, ctx: IRmanOracleContext, policy: IRetentionPolicy, config?: RmanConfig): Result<never, RmanError> | null {
  if (!onTape(statement)) return null;
  const match = BACKUP_MAINTENANCE.exec(statement);
  if (match === null) return null;
  const verb = (match[1] ?? match[2] ?? match[3]).toLowerCase().replace('validate', 'crosscheck');
  const before = /^DELETE (?:NOPROMPT )?OBSOLETE\b/i.test(statement) ? retentionPolicyLines(policy.describe()) : [];
  return err(rmanStackAfter(before, rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, verb, formatFailureTime(rmanWall(ctx))), ...tapeFailure(config)));
}
