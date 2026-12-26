import { ERROR_ACCOUNT_DISABLED, ERROR_ACCOUNT_LOCKED_OUT, ERROR_LOGON_TYPE_NOT_GRANTED, ERROR_ACCESS_DENIED, ERROR_BAD_NETPATH } from './win32ErrorText';

export const COMMON_SYSTEM_MESSAGES: ReadonlyMap<number, string> = new Map([
  [5, ERROR_ACCESS_DENIED],
  [53, ERROR_BAD_NETPATH],
  [67, 'The network name cannot be found.'],
  [85, 'The local device name is already in use.'],
  [1219, 'Multiple connections to a server or shared resource by the same user, using more than one user name, are not allowed. Disconnect all previous connections to the server or shared resource and try again.'],
  [1225, 'The remote computer refused the network connection.'],
  [1326, 'The user name or password is incorrect.'],
  [1355, 'The specified domain either does not exist or could not be contacted.'],
  [1909, ERROR_ACCOUNT_LOCKED_OUT],
  [6118, 'The list of servers for this workgroup is not currently available.'],
  [1331, ERROR_ACCOUNT_DISABLED],
  [1385, ERROR_LOGON_TYPE_NOT_GRANTED],
]);

export function systemErrorText(code: number, message: string): string {
  return `System error ${code} has occurred.\n\n${message}`;
}

export function commonSystemError(code: number): string {
  return systemErrorText(code, COMMON_SYSTEM_MESSAGES.get(code) ?? '');
}
