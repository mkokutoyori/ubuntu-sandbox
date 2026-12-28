export const VPN_LOG = { mute: 0, error: 1, warning: 2, info: 3, debug: 4, debugDetails: 5, debugAll: 6 } as const;
export type VpnLogLevel = (typeof VPN_LOG)[keyof typeof VPN_LOG];

const PREFIXES: readonly { readonly prefix: string; readonly color: string; readonly priority: string }[] = [
  { prefix: '        ', color: '', priority: 'err' },
  { prefix: 'ERROR:  ', color: '\u001b[0;31m', priority: 'err' },
  { prefix: 'WARN:   ', color: '\u001b[0;33m', priority: 'warning' },
  { prefix: 'INFO:   ', color: '', priority: 'info' },
  { prefix: 'DEBUG:  ', color: '\u001b[0;90m', priority: 'debug' },
  { prefix: 'DEBUG:  ', color: '\u001b[0;90m', priority: 'debug' },
  { prefix: 'DEBUG:  ', color: '\u001b[0;90m', priority: 'debug' },
];
const RESET = '\u001b[0;0m';

export interface VpnLogSink {
  readonly line: (text: string) => void;
  readonly syslog: (message: string, priority: string) => void;
  readonly terminal: boolean;
}

export class OpenFortiVpnLog {
  private level: number = VPN_LOG.info;
  private toSyslog = false;

  constructor(private readonly sink: VpnLogSink) {}

  louder(): void { this.level = Math.min(VPN_LOG.debugAll, this.level + 1); }

  quieter(): void { this.level = Math.max(VPN_LOG.mute, this.level - 1); }

  useSyslog(): void { this.toSyslog = true; }

  error(message: string): void { this.write(VPN_LOG.error, message); }

  warn(message: string): void { this.write(VPN_LOG.warning, message); }

  info(message: string): void { this.write(VPN_LOG.info, message); }

  debug(message: string): void { this.write(VPN_LOG.debug, message); }

  debugAll(message: string): void { this.write(VPN_LOG.debugAll, message); }

  raw(text: string): void { this.sink.line(text); }

  private write(level: VpnLogLevel, message: string): void {
    if (this.level < level) return;
    const { prefix, color, priority } = PREFIXES[level];
    if (this.toSyslog) this.sink.syslog(message, priority);
    else this.sink.line(this.sink.terminal ? `${color}${prefix}${message}${RESET}` : `${prefix}${message}`);
  }
}
