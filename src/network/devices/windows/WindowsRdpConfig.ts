import { RDP_PORT, RdpSessionTable } from './server/rdp/RdpSession';

export const TERMINAL_SERVER_KEY = 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Terminal Server';
export const DENY_CONNECTIONS_VALUE = 'fDenyTSConnections';
export const RDP_TCP_KEY = `${TERMINAL_SERVER_KEY}\\WinStations\\RDP-Tcp`;
export const PORT_NUMBER_VALUE = 'PortNumber';
export const ENABLE_WINSTATION_VALUE = 'fEnableWinStation';

export interface RdpRegistry {
  getItemPropertyValues(path: string): Record<string, string | number> | null;
  setItemProperty(path: string, name: string, value: string | number): string;
}

function valueNamed(values: Record<string, string | number> | null, name: string): string | number | undefined {
  if (!values) return undefined;
  const wanted = name.toLowerCase();
  for (const [key, value] of Object.entries(values)) {
    if (key.toLowerCase() === wanted) return value;
  }
  return undefined;
}

function dword(value: string | number | undefined): number | null {
  if (value === undefined || String(value).trim() === '') return null;
  const parsed = Number(value);
  return Number.isInteger(parsed) ? parsed : null;
}

export class WindowsRdpConfig {
  readonly sessions = new RdpSessionTable();
  private latchedPort: number | null = null;

  constructor(private readonly registry: RdpRegistry) {}

  get enabled(): boolean {
    return dword(valueNamed(this.registry.getItemPropertyValues(TERMINAL_SERVER_KEY), DENY_CONNECTIONS_VALUE)) === 0;
  }

  get listenerEnabled(): boolean {
    return dword(valueNamed(this.registry.getItemPropertyValues(RDP_TCP_KEY), ENABLE_WINSTATION_VALUE)) !== 0;
  }

  get configuredPort(): number {
    const port = dword(valueNamed(this.registry.getItemPropertyValues(RDP_TCP_KEY), PORT_NUMBER_VALUE));
    return port !== null && port > 0 && port <= 0xffff ? port : RDP_PORT;
  }

  get listeningPort(): number {
    return this.latchedPort ?? this.configuredPort;
  }

  listening(serviceRunning: boolean): boolean {
    const active = serviceRunning && this.enabled && this.listenerEnabled;
    this.latchedPort = active ? this.latchedPort ?? this.configuredPort : null;
    return active;
  }

  enable(): void { this.registry.setItemProperty(TERMINAL_SERVER_KEY, DENY_CONNECTIONS_VALUE, 0); }

  disable(): void { this.registry.setItemProperty(TERMINAL_SERVER_KEY, DENY_CONNECTIONS_VALUE, 1); }
}
