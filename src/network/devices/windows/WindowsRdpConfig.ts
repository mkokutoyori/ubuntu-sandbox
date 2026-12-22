import { RDP_PORT, RdpSessionTable, type RdpSessionLimits } from './server/rdp/RdpSession';
import { NEGOTIATE_SECURITY_LAYER, type RdpServerSecurity } from './server/rdp/RdpNegotiation';

export const TERMINAL_SERVER_KEY = 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Terminal Server';
export const DENY_CONNECTIONS_VALUE = 'fDenyTSConnections';
export const RDP_TCP_KEY = `${TERMINAL_SERVER_KEY}\\WinStations\\RDP-Tcp`;
export const POLICY_KEY = 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\Terminal Services';
export const PORT_NUMBER_VALUE = 'PortNumber';
export const ENABLE_WINSTATION_VALUE = 'fEnableWinStation';
export const USER_AUTHENTICATION_VALUE = 'UserAuthentication';
export const SECURITY_LAYER_VALUE = 'SecurityLayer';

export const MAX_DISCONNECTION_TIME_VALUE = 'MaxDisconnectionTime';
export const MAX_IDLE_TIME_VALUE = 'MaxIdleTime';
export const MAX_CONNECTION_TIME_VALUE = 'MaxConnectionTime';
export const RESET_BROKEN_VALUE = 'fResetBroken';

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

  constructor(private readonly registry: RdpRegistry) {
    this.sessions.attachLimits(() => this.sessionLimits);
  }

  get enabled(): boolean {
    return this.setting(TERMINAL_SERVER_KEY, DENY_CONNECTIONS_VALUE) === 0;
  }

  get listenerEnabled(): boolean {
    return dword(valueNamed(this.registry.getItemPropertyValues(RDP_TCP_KEY), ENABLE_WINSTATION_VALUE)) !== 0;
  }

  get security(): RdpServerSecurity {
    return {
      networkLevelAuthentication: (this.setting(RDP_TCP_KEY, USER_AUTHENTICATION_VALUE) ?? 1) !== 0,
      securityLayer: this.setting(RDP_TCP_KEY, SECURITY_LAYER_VALUE) ?? NEGOTIATE_SECURITY_LAYER,
    };
  }

  get sessionLimits(): RdpSessionLimits {
    const policies = this.registry.getItemPropertyValues(POLICY_KEY);
    const policy = (name: string): number => dword(valueNamed(policies, name)) ?? 0;
    return {
      disconnectedMs: policy(MAX_DISCONNECTION_TIME_VALUE), idleMs: policy(MAX_IDLE_TIME_VALUE),
      activeMs: policy(MAX_CONNECTION_TIME_VALUE), endAtLimit: policy(RESET_BROKEN_VALUE) === 1,
    };
  }

  private setting(key: string, name: string): number | null {
    return dword(valueNamed(this.registry.getItemPropertyValues(POLICY_KEY), name))
      ?? dword(valueNamed(this.registry.getItemPropertyValues(key), name));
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
