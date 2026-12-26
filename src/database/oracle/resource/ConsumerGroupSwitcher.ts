


import type { IEventBus, Unsubscribe } from '@/events/EventBus';
import type { SecurityEngine } from '../security/SecurityEngine';
import type { ResourceManager } from './ResourceManager';
import { hostNowDate } from '../time/OracleHostClock';

export interface SessionApplicationIdentity {
  readonly module: string | null;
  readonly action: string | null;
  readonly clientIdentifier: string | null;
}

export class ConsumerGroupSwitcher {
  private subs: Unsubscribe[] = [];
  /** Cumulative execution time per session id, in seconds. */
  private execSeconds = new Map<number, number>();

  private bus: IEventBus | null = null;

  constructor(
    private readonly deviceId: () => string,
    private readonly engine: SecurityEngine,
    private readonly rm: ResourceManager,
    private readonly applicationIdentity: (sid: number) => SessionApplicationIdentity | undefined,
    private readonly onRemapped: () => void,
  ) {}

  remap(sid: number): void {
    this.applyMapping(sid, 'MAPPING');
  }

  switchSession(sid: number, group: string | null): void {
    const session = this.engine.sessions.getSessionBySid(sid);
    if (!session) return;
    session.explicitConsumerGroup = group;
    this.remap(sid);
  }

  explicitGroupOf(sid: number): string | null {
    return this.engine.sessions.getSessionBySid(sid)?.explicitConsumerGroup ?? null;
  }

  sessionsOf(username: string): number[] {
    return this.engine.sessions.getAllSessions().filter(session => session.type === 'USER' && session.username === username).map(({ sid }) => sid);
  }

  isOpen(sid: number, serial: number): boolean {
    return this.engine.sessions.getSessionBySid(sid)?.serial === serial;
  }

  remapAll(): void {
    for (const session of this.engine.sessions.getAllSessions()) {
      if (session.type === 'USER') this.applyMapping(session.sid, 'MAPPING');
    }
    this.onRemapped();
  }

  attach(bus: IEventBus): void {
    this.stop();
    this.bus = bus;
    this.subs.push(
      bus.subscribe('oracle.security.connection-traced', (e) => {
        if (e.payload.deviceId !== this.deviceId()) return;
        if (e.payload.outcome !== 'SUCCESS') return;
        this.assignInitialGroup(e.payload.sessionId);
      }),

      bus.subscribe('oracle.instance.parameter-changed', (e) => {
        if (e.payload.deviceId !== this.deviceId()) return;
        if (e.payload.key === 'resource_manager_plan' && e.payload.scope !== 'SPFILE') this.remapAll();
      }),

      bus.subscribe('oracle.sql.executed', (e) => {
        if (e.payload.deviceId !== this.deviceId()) return;
        const sid = parseInt(e.payload.sessionId, 10) || 0;
        const group = this.engine.sessions.getSessionBySid(sid)?.resourceConsumerGroup;
        if (group !== undefined) this.rm.recordRequest(group);
        const elapsed = e.payload.elapsedMicros / 1_000_000;
        const total = (this.execSeconds.get(sid) ?? 0) + elapsed;
        this.execSeconds.set(sid, total);
        this.evaluateSwitch(sid, total);
      }),

      // Reset on shutdown.
      bus.subscribe('oracle.instance.state-changed', (e) => {
        if (e.payload.deviceId !== this.deviceId()) return;
        if (e.payload.newState !== 'SHUTDOWN') return;
        this.execSeconds.clear();
        this.rm.resetRuntimeStatistics();
      }),
    );
  }

  stop(): void {
    for (const u of this.subs) u();
    this.subs.length = 0;
  }

  // ── Internal ──────────────────────────────────────────────────────

  private assignInitialGroup(sid: number): void {
    this.applyMapping(sid, 'INITIAL');
  }

  private applyMapping(sid: number, reason: 'INITIAL' | 'MAPPING'): void {
    const s = this.engine.sessions.getSessionBySid(sid);
    if (!s) return;
    const identity = this.applicationIdentity(sid);
    const resolution = this.rm.resolveSession({
      username: s.username, service: s.service, osUser: s.osUser,
      program: s.program, machine: s.machine,
      module: identity?.module ?? null, action: identity?.action ?? null,
      clientIdentifier: identity?.clientIdentifier ?? null,
    }, s.explicitConsumerGroup);
    s.resourceMappingAttribute = resolution.mappingAttribute;
    s.mappedConsumerGroup = resolution.mappedConsumerGroup;
    if (resolution.consumerGroup !== s.resourceConsumerGroup) this.applySwitch(sid, resolution.consumerGroup, reason);
  }

  private evaluateSwitch(sid: number, totalSeconds: number): void {
    const s = this.engine.sessions.getSessionBySid(sid);
    if (!s) return;
    const target = this.rm.resolveSwitchTarget(s.resourceConsumerGroup, totalSeconds);
    if (target && target !== s.resourceConsumerGroup) {
      this.applySwitch(sid, target, 'TIME_QUANTUM');
    }
  }

  private applySwitch(sid: number, newGroup: string, reason: 'INITIAL' | 'MAPPING' | 'TIME_QUANTUM'): void {
    const s = this.engine.sessions.getSessionBySid(sid);
    if (!s) return;
    const oldGroup = s.resourceConsumerGroup;
    (s as { resourceConsumerGroup: string }).resourceConsumerGroup = newGroup;
    this.bus?.publish({
      topic: 'oracle.resource.consumer-group-switched',
      payload: {
        deviceId: this.deviceId(), sid: '', sessionId: sid,
        username: s.username, oldGroup, newGroup, reason,
        timestamp: hostNowDate(),
      },
    });
  }
}
