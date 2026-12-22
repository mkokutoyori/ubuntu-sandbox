export const WINRM_OPERATIONAL_LOG = 'Microsoft-Windows-WinRM/Operational';
export const WINRM_PROVIDER = 'Microsoft-Windows-WinRM';
export const POWERSHELL_RESOURCE_URI = 'http://schemas.microsoft.com/powershell/Microsoft.PowerShell';

export type WinRmEventId = 6 | 91 | 142 | 161 | 162 | 169 | 192;

interface WinRmEventDefinition {
  readonly entryType: 'Information' | 'Error';
  readonly task: { readonly id: number; readonly name: string };
  readonly opcode: { readonly id: number; readonly name: string };
  readonly keywords: string;
  readonly fields: readonly string[];
  readonly message: (...values: string[]) => string;
}

const INFO = { id: 0, name: 'Info' };
const USER_AUTHENTICATION = { id: 7, name: 'User authentication' };

export const WINRM_EVENTS: Readonly<Record<WinRmEventId, WinRmEventDefinition>> = {
  6: {
    entryType: 'Information', task: { id: 3, name: 'WSMan Session initialize' }, opcode: { id: 1, name: 'Start' }, keywords: '0x4000000000000002', fields: ['connection'],
    message: connection => `Creating WSMan Session. The connection string is: ${connection}`,
  },
  91: {
    entryType: 'Information', task: { id: 9, name: 'Request handling' }, opcode: INFO, keywords: '0x4000000000000004', fields: ['resourceUri'],
    message: uri => `Creating WSMan shell on server with ResourceUri: ${uri}`,
  },
  142: {
    entryType: 'Error', task: { id: 10, name: 'Response handling' }, opcode: { id: 2, name: 'Stop' }, keywords: '0x4000000000000002', fields: ['operationName', 'errorCode'],
    message: (operation, code) => `WSMan operation ${operation} failed, error code ${code}`,
  },
  161: { entryType: 'Error', task: USER_AUTHENTICATION, opcode: INFO, keywords: '0x400000000000000A', fields: ['authFailureMessage'], message: text => text },
  162: {
    entryType: 'Error', task: USER_AUTHENTICATION, opcode: INFO, keywords: '0x400000000000000A', fields: [],
    message: () => "Authenticating the user failed. The credentials didn't work.",
  },
  169: {
    entryType: 'Information', task: USER_AUTHENTICATION, opcode: INFO, keywords: '0x400000000000000C', fields: ['username', 'authenticationMechanism'],
    message: (user, mechanism) => `User ${user} authenticated successfully using ${mechanism} authentication`,
  },
  192: {
    entryType: 'Information', task: { id: 8, name: 'User authorization' }, opcode: INFO, keywords: '0x400000000000000C', fields: ['errorCode'],
    message: code => `The authorization of the user failed with error ${code}`,
  },
};

export const ERROR_ACCESS_DENIED = '5';
export const ERROR_WSMAN_CANNOT_CONNECT = '2150858770';

export type WinRmJournal = (eventId: WinRmEventId, ...values: string[]) => void;

export function winRmJournal(
  write: (log: string, source: string, eventId: number, entryType: string, message: string, data: Record<string, string>) => void,
): WinRmJournal {
  return (eventId, ...values) => {
    const definition = WINRM_EVENTS[eventId];
    write(WINRM_OPERATIONAL_LOG, WINRM_PROVIDER, eventId, definition.entryType, definition.message(...values),
      Object.fromEntries(definition.fields.map((field, index) => [field, values[index] ?? ''])));
  };
}
