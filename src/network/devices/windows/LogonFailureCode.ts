import type { WindowsLogonFailureCause } from './events';

const ERROR_LOGON_FAILURE = 1326;
const FAILURE_CODES: Partial<Record<WindowsLogonFailureCause, number>> = {
  'logon-hours': 1328,
  workstation: 1329,
  'password-expired': 1330,
  disabled: 1331,
  'logon-type': 1385,
  'no-logon-servers': 1311,
  expired: 1793,
  locked: 1909,
};

export function logonFailureCode(cause: WindowsLogonFailureCause): number {
  return FAILURE_CODES[cause] ?? ERROR_LOGON_FAILURE;
}
