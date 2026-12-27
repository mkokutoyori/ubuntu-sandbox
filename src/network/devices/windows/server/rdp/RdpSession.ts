import { type IEventBus } from '@/events/EventBus';
import { detachedBus } from '@/events/BusHolder';
import { simulationNowMs } from '@/network/core/SystemClock';

export const RDP_PORT = 3389;

export const SERVICES_SESSION_ID = 0;
export const CONSOLE_SESSION_ID = 1;
export const LISTENER_SESSION_ID = 65536;
const FIRST_REMOTE_SESSION_ID = 2;

export interface RdpSessionLimits {
  readonly disconnectedMs: number;
  readonly idleMs: number;
  readonly activeMs: number;
  readonly endAtLimit: boolean;
}

export interface RdpSessionExpiry {
  readonly sessionId: number;
  readonly action: 'disconnect' | 'logoff';
}

export const NO_SESSION_LIMITS: RdpSessionLimits = { disconnectedMs: 0, idleMs: 0, activeMs: 0, endAtLimit: false };

export interface RdpSessionState {
  readonly sessionId: number;
  readonly sessionName: string | null;
  readonly userName: string | null;
  readonly state: 'Connected' | 'Active' | 'Disconnected';
  readonly clientAddress: string;
  readonly clientName: string | null;
  readonly logonTimeMs: number;
  readonly lastInputMs: number;
  readonly stateSinceMs: number;
  readonly limits: RdpSessionLimits;
}

type RdpSessionRecord = { -readonly [K in keyof RdpSessionState]: RdpSessionState[K] };

export class RdpSessionTable {
  private readonly sessions = new Map<number, RdpSessionRecord>();
  private readonly transports = new Map<number, () => void>();
  private connections = 0;
  private bus: IEventBus = detachedBus();
  private deviceId = '';
  private now: () => number = simulationNowMs;
  private limitsInForce: () => RdpSessionLimits = () => NO_SESSION_LIMITS;

  attachBus(bus: IEventBus, deviceId: string): void {
    this.bus = bus;
    this.deviceId = deviceId;
  }

  attachClock(now: () => number): void {
    this.now = now;
  }

  attachLimits(limits: () => RdpSessionLimits): void {
    this.limitsInForce = limits;
  }

  expired(): RdpSessionExpiry[] {
    const now = this.now();
    const over = (since: number, limit: number): boolean => limit > 0 && now - since >= limit;
    return [...this.sessions.values()].flatMap(({ sessionId, state, stateSinceMs, lastInputMs, limits }): RdpSessionExpiry[] => {
      if (state === 'Disconnected') return over(stateSinceMs, limits.disconnectedMs) ? [{ sessionId, action: 'logoff' }] : [];
      if (state !== 'Active' || !(over(lastInputMs, limits.idleMs) || over(stateSinceMs, limits.activeMs))) return [];
      return [{ sessionId, action: limits.endAtLimit ? 'logoff' : 'disconnect' }];
    });
  }

  accept(clientAddress: string, clientName: string | null = null): number {
    let sessionId = FIRST_REMOTE_SESSION_ID;
    while (this.sessions.has(sessionId)) sessionId++;
    this.sessions.set(sessionId, {
      sessionId, sessionName: `rdp-tcp#${this.connections++}`, userName: null, state: 'Connected', clientAddress, clientName,
      logonTimeMs: this.now(), lastInputMs: this.now(), stateSinceMs: this.now(), limits: NO_SESSION_LIMITS,
    });
    return sessionId;
  }

  logon(acceptedSessionId: number, userName: string): { sessionId: number; reconnected: boolean } | null {
    const accepted = this.sessions.get(acceptedSessionId);
    if (accepted === undefined || accepted.state !== 'Connected') return null;
    const dormant = [...this.sessions.values()].find((session) => (
      session.state === 'Disconnected' && session.userName?.toLowerCase() === userName.toLowerCase()
    ));
    const session = dormant ?? accepted;
    if (dormant !== undefined) this.sessions.delete(acceptedSessionId);
    const { sessionName, clientAddress, clientName } = accepted;
    const now = this.now();
    Object.assign(session, {
      userName: dormant?.userName ?? userName, state: 'Active', sessionName, clientAddress, clientName, lastInputMs: now, stateSinceMs: now,
      limits: this.limitsInForce(),
      logonTimeMs: dormant?.logonTimeMs ?? now,
    });
    const transport = this.transports.get(acceptedSessionId);
    if (dormant !== undefined && transport !== undefined) {
      this.transports.delete(acceptedSessionId);
      this.transports.set(dormant.sessionId, transport);
    }
    this.publishEstablished(session, userName);
    return { sessionId: session.sessionId, reconnected: dormant !== undefined };
  }

  list(): RdpSessionState[] {
    return [...this.sessions.values()].sort((a, b) => a.sessionId - b.sessionId).map((session) => ({ ...session }));
  }

  get(sessionId: number): RdpSessionState | null {
    const session = this.sessions.get(sessionId);
    return session ? { ...session } : null;
  }

  touch(sessionId: number): void {
    const session = this.sessions.get(sessionId);
    if (session) session.lastInputMs = this.now();
  }

  bindTransport(sessionId: number, close: () => void): void {
    this.transports.set(sessionId, close);
  }

  disconnect(sessionId: number): boolean {
    const session = this.sessions.get(sessionId);
    this.transports.delete(sessionId);
    if (!session || session.state === 'Disconnected') return false;
    if (session.state === 'Connected') {
      this.sessions.delete(sessionId);
      return false;
    }
    session.state = 'Disconnected';
    session.stateSinceMs = this.now();
    session.sessionName = null;
    return true;
  }

  drop(sessionId: number): boolean {
    const session = this.sessions.get(sessionId);
    if (!session || session.state === 'Disconnected') return false;
    const close = this.transports.get(sessionId);
    if (close === undefined) return this.disconnect(sessionId);
    close();
    return true;
  }

  logoff(sessionId: number): boolean {
    const existed = this.sessions.delete(sessionId);
    const close = this.transports.get(sessionId);
    this.transports.delete(sessionId);
    if (existed) this.bus.publish({ topic: 'rdp.session.closed', payload: { deviceId: this.deviceId, sessionId } });
    close?.();
    return existed;
  }

  private publishEstablished(session: RdpSessionRecord, userName: string): void {
    this.bus.publish({
      topic: 'rdp.session.established',
      payload: { deviceId: this.deviceId, sessionId: session.sessionId, userName, clientAddress: session.clientAddress },
    });
  }
}
