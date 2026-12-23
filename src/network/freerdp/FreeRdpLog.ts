export type FreeRdpLogLevel = 'INFO' | 'WARN' | 'ERROR';

export interface FreeRdpTerminal {
  write(fd: 1 | 2, text: string): void;
  readLine(prompt: string): Promise<string | null>;
  readSecret(prompt: string): Promise<string | null>;
}

const CONNECT_ERROR_CLASS = 0x00020000;

export const FREERDP_ERRORS = {
  dnsNameNotFound: { name: 'ERRCONNECT_DNS_NAME_NOT_FOUND', code: 0x05, exit: 140 },
  connectFailed: { name: 'ERRCONNECT_CONNECT_FAILED', code: 0x06, exit: 141 },
  preConnectFailed: { name: 'ERRCONNECT_PRE_CONNECT_FAILED', code: 0x01, exit: 136 },
  tlsConnectFailed: { name: 'ERRCONNECT_TLS_CONNECT_FAILED', code: 0x08, exit: 143 },
  authenticationFailed: { name: 'ERRCONNECT_AUTHENTICATION_FAILED', code: 0x09, exit: 132 },
  insufficientPrivileges: { name: 'ERRCONNECT_INSUFFICIENT_PRIVILEGES', code: 0x0a, exit: 144 },
  connectCancelled: { name: 'ERRCONNECT_CONNECT_CANCELLED', code: 0x0b, exit: 145 },
  securityNegotiationFailed: { name: 'ERRCONNECT_SECURITY_NEGO_CONNECT_FAILED', code: 0x0c, exit: 133 },
  transportFailed: { name: 'ERRCONNECT_CONNECT_TRANSPORT_FAILED', code: 0x0d, exit: 147 },
  passwordExpired: { name: 'ERRCONNECT_PASSWORD_EXPIRED', code: 0x0e, exit: 148 },
  accountDisabled: { name: 'ERRCONNECT_ACCOUNT_DISABLED', code: 0x12, exit: 151 },
  logonFailure: { name: 'ERRCONNECT_LOGON_FAILURE', code: 0x14, exit: 134 },
  accountLockedOut: { name: 'ERRCONNECT_ACCOUNT_LOCKED_OUT', code: 0x18, exit: 135 },
  accountExpired: { name: 'ERRCONNECT_ACCOUNT_EXPIRED', code: 0x19, exit: 157 },
  logonTypeNotGranted: { name: 'ERRCONNECT_LOGON_TYPE_NOT_GRANTED', code: 0x1a, exit: 158 },
  noOrMissingCredentials: { name: 'ERRCONNECT_NO_OR_MISSING_CREDENTIALS', code: 0x1b, exit: 159 },
} as const;

export type FreeRdpError = (typeof FREERDP_ERRORS)[keyof typeof FREERDP_ERRORS];

export const hexadecimal = (value: number): string => value.toString(16).toUpperCase().padStart(8, '0');

export class FreeRdpLog {
  private threadOffset = 0;

  constructor(
    private readonly terminal: FreeRdpTerminal,
    private readonly processId: number,
    private readonly now: () => Date,
  ) {}

  enterClientThread(): void {
    this.threadOffset = 1;
  }

  info(module: string, text: string): void {
    this.log('INFO', module, text);
  }

  warn(module: string, text: string): void {
    this.log('WARN', module, text);
  }

  error(module: string, text: string): void {
    this.log('ERROR', module, text);
  }

  lastError(reporter: string, error: FreeRdpError): FreeRdpError {
    this.error('freerdp.core', `${reporter}:freerdp_set_last_error_ex ${error.name} [0x${hexadecimal(CONNECT_ERROR_CLASS + error.code)}]`);
    return error;
  }

  private log(level: FreeRdpLogLevel, module: string, text: string): void {
    const at = this.now();
    const two = (value: number): string => String(value).padStart(2, '0');
    const time = `${two(at.getHours())}:${two(at.getMinutes())}:${two(at.getSeconds())}:${String(at.getMilliseconds()).padStart(3, '0')}`;
    this.terminal.write(level === 'INFO' ? 1 : 2, `[${time}] [${this.processId}:${this.processId + this.threadOffset}] [${level}][com.${module}] - ${text}\n`);
  }
}
