import type { IEventBus, Unsubscribe } from '@/events/EventBus';
import type { Equipment } from '@/network/equipment/Equipment';

export interface SyslogHost {
  logSyslog(facilityPrioritySpec: string, tag: string, message: string, pid?: number): boolean;
}

export interface OracleAuditSyslogSyncCtx {
  resolveDevice(deviceId: string): Equipment | null;
}

export class OracleAuditSyslogSync {
  private subscription: Unsubscribe | null = null;

  constructor(
    private readonly bus: IEventBus,
    private readonly ctx: OracleAuditSyslogSyncCtx,
  ) {}

  start(): void {
    this.subscription ??= this.bus.subscribe('oracle.audit.syslog-sent', ({ payload }) => {
      this.host(payload.deviceId)?.logSyslog(payload.level, payload.ident, payload.message, payload.spid);
    });
  }

  stop(): void {
    this.subscription?.();
    this.subscription = null;
  }

  private host(deviceId: string): SyslogHost | null {
    const device = this.ctx.resolveDevice(deviceId) as unknown as Partial<SyslogHost> | null;
    return device && typeof device.logSyslog === 'function' ? (device as SyslogHost) : null;
  }
}
