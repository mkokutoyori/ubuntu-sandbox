import type { LapsPolicy } from './LapsPolicy';

export const LAPS_OPERATIONAL_LOG = 'Microsoft-Windows-LAPS/Operational';
export const LAPS_PROVIDER = 'Microsoft-Windows-LAPS';

export interface LapsEvent { readonly id: number; readonly type: 'Information' | 'Error'; readonly message: string }

const flag = (value: boolean): string => (value ? '1' : '0');
const event = (id: number, message: string, type: LapsEvent['type'] = 'Information'): LapsEvent => ({ id, type, message });

export const LapsEvents = {
  starting: () => event(10003, 'LAPS policy processing is now starting.'),
  succeeded: () => event(10004, 'LAPS policy processing succeeded.'),
  failed: (code: number) => event(10005,
    `LAPS policy processing failed with the error code below.\n\nError code: ${code.toString(16).toUpperCase()}`, 'Error'),
  directoryUpdated: () => event(10018, 'LAPS successfully updated Active Directory with the new password.'),
  accountUpdated: (account: string, rid: string) => event(10020,
    `LAPS successfully updated the local admin account with the new password.\n\nAccount name: ${account}\nAccount RID: ${rid}`),
  policy: (policy: LapsPolicy) => event(10021, [
    'The current LAPS policy is configured as follows:', '',
    'Policy source: GPO',
    'Backup directory: Active Directory',
    `Local administrator account name: ${policy.administratorAccountName}`,
    `Password age in days: ${policy.passwordAgeDays}`,
    `Password complexity: ${policy.passwordComplexity}`,
    `Password length: ${policy.passwordLength}`,
    `Password expiration protection enabled: ${flag(policy.expirationProtection)}`,
    `Password encryption enabled: ${flag(policy.encryption)}`,
    `Password encryption target principal: ${policy.encryptionPrincipal}`,
    `Password encrypted history size: ${policy.encryptedHistorySize}`,
    'Backup DSRM password on domain controllers: 0',
  ].join('\n')),
} as const;
