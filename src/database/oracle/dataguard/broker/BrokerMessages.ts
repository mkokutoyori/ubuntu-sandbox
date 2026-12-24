import { ORACLE_ERRORS, oracleError } from '../../OracleConfig';

export const DGMGRL_MESSAGES = {
  FAILED: 'Failed.',
  SUCCEEDED: 'Succeeded.',
  ENABLED: 'Enabled.',
  DISABLED: 'Disabled.',
  UNRECOGNIZED: 'Unrecognized command "%s", try "help"',
  OBJECT_NOT_FOUND: 'Object "%s" was not found',
  INSTANCE_NOT_FOUND: 'Instance "%s" was not found',
  UNDETERMINED: 'Configuration details cannot be determined by DGMGRL',
  CONFIGURATION_CREATED: 'Configuration "%s" created with primary database "%s"',
  CONFIGURATION_REMOVED: 'Removed configuration',
  DATABASE_ADDED: 'Database "%s" added',
  DATABASE_REMOVED: 'Removed database "%s" from the configuration',
  PRIMARY_NOT_REMOVABLE: 'Primary database cannot be removed',
  PROPERTY_UPDATED: 'Property "%s" updated',
  STATUS_NOT_RETRIEVED: 'DGM-17016: failed to retrieve status for database "%s"',
  SWITCHOVER_NOW: 'Performing switchover NOW, please wait...',
  SWITCHOVER_SUCCEEDED: 'Switchover succeeded, new primary is "%s"',
  SWITCHOVER_REFUSED: 'Unable to switchover, primary database is still "%s"',
  CONNECTION_REQUIRED: 'Operation requires a connection to database "%s"',
  CONNECTING: 'Connecting ...',
  CONNECTED_TO: 'Connected to "%s"',
  CONNECT_TO_INSTANCE: '\tconnect to instance "%s" of database "%s"',
  NO_LONGER_CONNECTED: 'Warning: You are no longer connected to ORACLE.',
  NEW_PRIMARY_OPENING: 'New primary database "%s" is opening...',
  STARTUP_REQUIRED: 'Operation requires start up of instance "%s" on database "%s"',
  STARTING_INSTANCE: 'Starting instance "%s"...',
  FINISH_SWITCHOVER: 'Please complete the following steps to finish switchover:',
  START_AND_MOUNT: '\tstart up and mount instance "%s" of database "%s"',
  FAILOVER_NOW: 'Performing failover NOW, please wait...',
  FAILOVER_SUCCEEDED: 'Failover succeeded, new primary is "%s"',
  FAILOVER_REFUSED: 'Unable to failover',
  REINSTATING: 'Reinstating database "%s", please wait...',
  REINSTATED: 'Reinstatement of database "%s" succeeded',
  NOT_REINSTATED: 'Reinstatement of database "%s" failed',
  OBSERVER_STARTED: "Observer '%s' started",
  OBSERVER_STOPPED: 'Observer stopped.',
  OBSERVER_NOT_STARTED: 'Failed to start the observer.',
  NO_OBSERVERS: 'No observers.',
  SYNTAX_ERROR: 'Syntax error before or at "%s"',
} as const;

export const brokerMessage = oracleError;

export function refused(error: string, detail: readonly string[] = []): string[] {
  return [`Error: ${error}`, '', ...detail, DGMGRL_MESSAGES.FAILED];
}

export function undetermined(error: string): string[] {
  return [error, '', DGMGRL_MESSAGES.UNDETERMINED];
}

export function objectNotFound(name: string): string[] {
  return [brokerMessage(DGMGRL_MESSAGES.OBJECT_NOT_FOUND, name)];
}

const ANSWERED_WITHOUT_DETAILS = /^(SHOW|ENABLE|DISABLE|EDIT|FAILOVER|VALIDATE|REINSTATE)\b/i;
const ANSWERED_AS_AN_ERROR = /^SWITCHOVER\b/i;

export function brokerNotStarted(command: string): string[] {
  const reason = ORACLE_ERRORS.ORA_16525;
  if (ANSWERED_WITHOUT_DETAILS.test(command)) return undetermined(reason);
  if (ANSWERED_AS_AN_ERROR.test(command)) return ['Error: ', ...undetermined(reason)];
  return ['Error: ', reason, ''];
}
