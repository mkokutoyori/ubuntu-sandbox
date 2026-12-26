/**
 * OracleSystemdSync — keeps `oracle-database-<SID>.service` and
 * `oracle-listener-<SID>.service` on the underlying Linux machine in
 * lockstep with the Oracle instance / listener state — in BOTH
 * directions, like a real host where dbstart/dbshut and the unit files
 * wrap the same engine:
 *
 *   Oracle → systemd (`oracle.instance.state-changed`,
 *   `oracle.listener.event`): STARTUP/SHUTDOWN and lsnrctl start/stop
 *   flip the corresponding unit active/inactive.
 *
 *   systemd → Oracle (`linux.service.started/stopped/restarted`):
 *   `systemctl start/stop oracle-…` actually drives the instance and
 *   listener state machines instead of only spawning a wrapper process.
 *
 * Convergence is guaranteed by idempotence on both sides: each handler
 * first checks the target state and no-ops when already there, and the
 * service manager emits no lifecycle event for no-op start/stop — so a
 * round trip always terminates after one cycle.
 *
 * Mirrors the design of `OracleFilesystemSync`. The adapter is
 * device-agnostic — it goes through a thin SystemdHost capability
 * interface, which the LinuxServer/LinuxMachine satisfies through a
 * new sync method (see LinuxMachine.installSystemdUnit).
 */

import type { IEventBus, Unsubscribe } from '@/events/EventBus';
import type { Equipment } from '@/network/equipment/Equipment';
import { DEFAULT_LISTENER } from '@/database/oracle/listener/ListenerConfiguration';
import { listenerUnit, listenerUnitName } from '@/database/oracle/listener/ListenerUnit';
import type { SystemdUnitSpec } from '@/network/devices/linux/service/InstalledUnit';
import type { OracleDatabase } from '@/database/oracle/OracleDatabase';

/** Minimal capability surface this adapter needs from the device. */
export interface SystemdHost {
  /**
   * Idempotently install the given systemd unit and mark its
   * post-boot state ('active' or 'inactive'). Implementations should
   * write a unit file to /etc/systemd/system, daemon-reload, and
   * start/stop the service.
   */
  installSystemdUnit(spec: SystemdUnitSpec, desired: 'active' | 'inactive'): void;
}

export interface OracleSystemdSyncCtx {
  resolveDevice(deviceId: string): Equipment | null;
  /**
   * Resolve a deviceId to its OracleDatabase — required for the
   * systemd → Oracle direction. Optional so existing wirings that only
   * need the forward direction keep working unchanged.
   */
  resolveDatabase?(deviceId: string): OracleDatabase | null;
}

export class OracleSystemdSync {
  private subs: Unsubscribe[] = [];

  constructor(
    private readonly bus: IEventBus,
    private readonly ctx: OracleSystemdSyncCtx,
  ) {}

  start(): void {
    if (this.subs.length > 0) return;
    this.subs.push(
      this.bus.subscribe('oracle.instance.state-changed', (e) => {
        const host = this.host(e.payload.deviceId);
        if (!host) return;
        // Only the terminal states drive the unit. NOMOUNT/MOUNT are
        // transient phases of one STARTUP/SHUTDOWN — flapping the unit
        // through inactive mid-startup would kill its own processes
        // (and, with the reverse direction below, shut the instance
        // back down).
        if (e.payload.newState === 'OPEN') {
          host.installSystemdUnit(databaseUnit(e.payload.sid), 'active');
        } else if (e.payload.newState === 'SHUTDOWN') {
          host.installSystemdUnit(databaseUnit(e.payload.sid), 'inactive');
        }
      }),

      this.bus.subscribe('oracle.listener.event', (e) => {
        const host = this.host(e.payload.deviceId);
        if (!host) return;
        const desired: 'active' | 'inactive' = e.payload.state === 'running' ? 'active' : 'inactive';
        host.installSystemdUnit(listenerUnit(e.payload.sid, e.payload.listener, e.payload.port ?? 1521), desired);
      }),

      // systemd → Oracle: systemctl start/stop genuinely runs the engine.
      this.bus.subscribe('linux.service.started', (e) =>
        this.onServiceLifecycle(e.payload.deviceId, e.payload.name, 'started')),
      this.bus.subscribe('linux.service.restarted', (e) =>
        this.onServiceLifecycle(e.payload.deviceId, e.payload.name, 'started')),
      this.bus.subscribe('linux.service.stopped', (e) =>
        this.onServiceLifecycle(e.payload.deviceId, e.payload.name, 'stopped')),
    );
  }

  /**
   * Drive the Oracle engine from a service lifecycle transition. Every
   * branch is guarded by the engine's current state, so events that the
   * forward direction itself produced converge as no-ops.
   */
  private onServiceLifecycle(deviceId: string, unitName: string, kind: 'started' | 'stopped'): void {
    const db = this.ctx.resolveDatabase?.(deviceId);
    if (!db) return;
    const sid = db.instance.config.sid;

    const listener = db.instance.allListeners().find((candidate) => listenerUnitName(sid, candidate.name) === unitName);
    if (listener !== undefined) {
      if (kind === 'started' && !listener.running) db.instance.startListener(listener.name);
      else if (kind === 'stopped' && listener.running) db.instance.stopListener(listener.name);
      return;
    }

    if (unitName === `oracle-database-${sid}`) {
      if (kind === 'started' && db.instance.state === 'SHUTDOWN') {
        db.instance.startup();
      } else if (kind === 'stopped' && db.instance.state !== 'SHUTDOWN') {
        // dbshut performs an immediate shutdown — same here.
        db.instance.terminate();
      }
    }
  }

  stop(): void {
    for (const u of this.subs) u();
    this.subs.length = 0;
  }

  private host(deviceId: string): SystemdHost | null {
    const dev = this.ctx.resolveDevice(deviceId) as unknown as Partial<SystemdHost> | null;
    return dev && typeof dev.installSystemdUnit === 'function' ? (dev as SystemdHost) : null;
  }
}

export function listenerStoppedOn(host: unknown, sid: string): boolean {
  const machine = host as { isServiceActive?: (name: string) => boolean } | null;
  return typeof machine?.isServiceActive === 'function' && !machine.isServiceActive(listenerUnitName(sid, DEFAULT_LISTENER));
}

function databaseUnit(sid: string): SystemdUnitSpec {
  return {
    name: `oracle-database-${sid}`,
    description: `Oracle Database (SID=${sid})`,
    execStart: '/u01/app/oracle/product/19c/dbhome_1/bin/dbstart',
    execStop:  '/u01/app/oracle/product/19c/dbhome_1/bin/dbshut',
    user: 'oracle',
    after: ['oracle-listener-' + sid, 'network-online.target'],
  };
}
