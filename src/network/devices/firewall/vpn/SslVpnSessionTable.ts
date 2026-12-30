import { simulationNowMs } from '@/network/core/SystemClock';

export type SslVpnSessionMode = 'web' | 'tunnel';

export interface SslVpnSessionRequest {
  readonly user: string;
  readonly group?: string;
  readonly sourceIp: string;
  readonly mode: SslVpnSessionMode;
  readonly authType?: string;
  readonly tunnelIp?: string;
}

export interface SslVpnSession {
  readonly index: number;
  readonly user: string;
  readonly group: string;
  readonly sourceIp: string;
  readonly mode: SslVpnSessionMode;
  readonly authType: string;
  readonly openedAt: number;
  readonly tunnelIp: string;
  readonly lastActivityAt: number;
  readonly bytesReceived: number;
  readonly bytesSent: number;
}

export const SSL_VPN_DEFAULT_IDLE_TIMEOUT = 300;
export const SSL_VPN_DEFAULT_AUTH_TIMEOUT = 28800;

type SessionRecord = { -readonly [Field in keyof SslVpnSession]: SslVpnSession[Field] };

export class SslVpnSessionTable {
  private readonly sessions = new Set<SessionRecord>();
  private readonly nextIndex: Record<SslVpnSessionMode, number> = { web: 0, tunnel: 0 };
  private readonly closeListeners = new Set<(session: SslVpnSession) => void>();
  private idleTimeout = SSL_VPN_DEFAULT_IDLE_TIMEOUT;
  private authTimeout = SSL_VPN_DEFAULT_AUTH_TIMEOUT;

  constructor(private readonly now: () => number = () => simulationNowMs()) {}

  setIdleTimeout(seconds: number): void { this.idleTimeout = seconds; }

  setAuthTimeout(seconds: number): void { this.authTimeout = seconds; }

  getIdleTimeout(): number { return this.idleTimeout; }

  getAuthTimeout(): number { return this.authTimeout; }

  onClosed(listener: (session: SslVpnSession) => void): void { this.closeListeners.add(listener); }

  open(request: SslVpnSessionRequest): SslVpnSession {
    const at = this.now();
    const session: SessionRecord = {
      index: this.nextIndex[request.mode]++,
      user: request.user,
      group: request.group ?? '',
      sourceIp: request.sourceIp,
      mode: request.mode,
      authType: request.authType ?? '1(1)',
      openedAt: at,
      lastActivityAt: at,
      tunnelIp: request.tunnelIp ?? '',
      bytesReceived: 0,
      bytesSent: 0,
    };
    this.sessions.add(session);
    return session;
  }

  noteActivity(session: SslVpnSession, bytes: { readonly received?: number; readonly sent?: number } = {}): void {
    const record = session as SessionRecord;
    if (!this.sessions.has(record)) return;
    record.lastActivityAt = this.now();
    record.bytesReceived += bytes.received ?? 0;
    record.bytesSent += bytes.sent ?? 0;
  }

  remaining(session: SslVpnSession): number { return this.secondsLeft(session.lastActivityAt, this.idleTimeout); }

  durationOf(session: SslVpnSession): number {
    return Math.max(0, Math.floor((this.now() - session.openedAt) / 1000));
  }

  nextExpiryInMs(): number | null {
    const deadlines = [...this.sessions].flatMap((session) => [
      ...(this.idleTimeout > 0 ? [session.lastActivityAt + this.idleTimeout * 1000] : []),
      ...(this.authTimeout > 0 ? [session.openedAt + this.authTimeout * 1000] : []),
    ]);
    return deadlines.length === 0 ? null : Math.max(0, Math.min(...deadlines) - this.now());
  }

  prune(): void {
    for (const session of [...this.sessions]) {
      const idle = this.idleTimeout > 0 && this.remaining(session) === 0;
      const reauthenticate = this.authTimeout > 0 && this.secondsLeft(session.openedAt, this.authTimeout) === 0;
      if (idle || reauthenticate) this.end(session);
    }
  }

  list(mode?: SslVpnSessionMode): readonly SslVpnSession[] {
    this.prune();
    const all = [...this.sessions].sort((a, b) => a.index - b.index);
    return mode === undefined ? all : all.filter(session => session.mode === mode);
  }

  byIndex(index: number, mode: SslVpnSessionMode): SslVpnSession | undefined {
    return this.list(mode).find((session) => session.index === index);
  }

  end(session: SslVpnSession): boolean {
    if (!this.sessions.delete(session as SessionRecord)) return false;
    for (const listener of this.closeListeners) listener(session);
    return true;
  }

  closeAll(mode?: SslVpnSessionMode): number {
    const doomed = this.list(mode);
    for (const session of doomed) this.end(session);
    return doomed.length;
  }

  private secondsLeft(since: number, limit: number): number {
    if (limit <= 0) return 0;
    return Math.max(0, limit - Math.floor((this.now() - since) / 1000));
  }
}
