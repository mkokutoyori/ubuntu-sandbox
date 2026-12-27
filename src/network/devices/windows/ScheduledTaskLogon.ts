import type { WindowsLogonFailureCause } from './events';
import { WIN32_MESSAGES } from './Win32Messages';
import { logonFailureCode } from './LogonFailureCode';
import { isBuiltinServiceAccount } from './WindowsServiceManager';

export type TaskLogonMethod = 'interactive' | 'password' | 's4u';

export interface TaskLogon {
  readonly method: TaskLogonMethod;
  readonly password?: string;
}

export interface TaskAccounts {
  knows(account: string): boolean;
  verify(account: string, password: string): WindowsLogonFailureCause | null;
}

const NO_SUCH_ACCOUNT = 1332;

export function taskLogonRefusal(accounts: TaskAccounts, account: string, logon: TaskLogon): string | null {
  if (isBuiltinServiceAccount(account)) return null;
  if (logon.password !== undefined || logon.method === 'password') {
    const failure = accounts.verify(account, logon.password ?? '');
    return failure === null || failure === 'logon-type' ? null : WIN32_MESSAGES.get(logonFailureCode(failure)) ?? null;
  }
  return accounts.knows(account) ? null : WIN32_MESSAGES.get(NO_SUCH_ACCOUNT)!;
}

export function taskLogonMode(account: string | undefined, logon: TaskLogon | undefined): string {
  return !isBuiltinServiceAccount(account ?? '') && (logon?.method ?? 'interactive') === 'interactive' ? 'Interactive only' : 'Interactive/Background';
}

const XML_LOGON_TYPES: Readonly<Record<TaskLogonMethod, string>> = { interactive: 'InteractiveToken', password: 'Password', s4u: 'S4U' };

export function taskLogonTypeXml(logon: TaskLogon | undefined): string {
  return XML_LOGON_TYPES[logon?.method ?? 'interactive'];
}

export function taskLogonOf(logonType: string, password: string | undefined): TaskLogon {
  switch (logonType.toLowerCase()) {
    case 'password': return { method: 'password', password: password ?? '' };
    case 's4u': return { method: 's4u' };
    default: return { method: 'interactive' };
  }
}
