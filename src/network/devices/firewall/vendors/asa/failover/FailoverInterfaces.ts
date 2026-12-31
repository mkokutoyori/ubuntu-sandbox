import type { AsaFirewall } from '../AsaFirewall';
import type { AsaFailoverSettings } from './AsaFailoverSettings';
import type { LinkCondition, UnitInterface } from './FailoverMessages';

const TESTS = 16;
const NEIGHBOURS_ASKED = 10;

interface Watch {
  helloAt?: number;
  frameAt?: number;
  testingSince?: number;
  silent: boolean;
  failed: boolean;
}

export class FailoverInterfaces {
  private readonly watches = new Map<string, Watch>();

  constructor(private readonly fw: AsaFirewall, private readonly settings: AsaFailoverSettings) {}

  private watch(port: string): Watch {
    const known = this.watches.get(port) ?? { silent: false, failed: false };
    this.watches.set(port, known);
    return known;
  }

  forget(): void { this.watches.clear(); }

  named(): readonly { readonly port: string; readonly nameif: string }[] {
    return this.fw.interfaceNames().flatMap((port) => {
      const nameif = this.fw.getZoneTable().zoneOf(port);
      return nameif === undefined || this.fw.getPort(port) === undefined || this.settings.reserves(port) ? [] : [{ port, nameif }];
    });
  }

  isMonitored(port: string, nameif: string): boolean {
    return this.settings.monitoring.get(nameif) ?? this.fw.getVlanInterface(port) === undefined;
  }

  heardHello(port: string): void {
    Object.assign(this.watch(port), { helloAt: this.fw.now(), frameAt: this.fw.now(), testingSince: undefined, silent: false, failed: false });
  }

  heardFrame(port: string): void {
    const watch = this.watch(port);
    watch.frameAt = this.fw.now();
    watch.silent = false;
    watch.failed = false;
  }

  condition(port: string): LinkCondition {
    if (this.fw.getPort(port)?.isConnected() !== true) return 'No Link';
    if (!this.fw.getInterfaceTable().isUp(port)) return 'Link Down';
    if (this.fw.getPort(port)?.isOperationallyUp() !== true) return 'No Link';
    const watch = this.watch(port);
    if (watch.failed) return 'Failed';
    return watch.testingSince === undefined ? 'Normal' : 'Testing';
  }

  report(): readonly UnitInterface[] {
    return this.named().map(({ port, nameif }) => {
      const watch = this.watch(port);
      return {
        nameif, address: this.addressShown(port), condition: this.condition(port),
        monitored: this.isMonitored(port, nameif), waiting: watch.helloAt === undefined, receives: !watch.silent && watch.frameAt !== undefined,
      };
    });
  }

  private addressShown(port: string): string {
    const local = this.fw.ipv6Settings().linkLocalOf(port);
    return `${this.fw.getInterfaceTable().get(port)?.ip ?? '0.0.0.0'}${local === undefined ? '' : `/${local}`}`;
  }

  failures(): number {
    return this.report().filter(({ monitored, condition }) => monitored && condition !== 'Normal' && condition !== 'Testing').length;
  }

  monitoredCount(): number { return this.report().filter(({ monitored }) => monitored).length; }

  examine(peer: readonly UnitInterface[]): void {
    const { pollMs, holdMs } = this.settings.interfaceTimers;
    const patience = Math.round(holdMs / pollMs / 2) * pollMs;
    const now = this.fw.now();
    for (const { port, nameif } of this.named()) {
      const watch = this.watch(port);
      const condition = this.condition(port);
      if (condition === 'No Link' || condition === 'Link Down') {
        Object.assign(watch, { helloAt: undefined, frameAt: undefined, testingSince: undefined, silent: false, failed: false });
        continue;
      }
      if (watch.helloAt !== undefined && watch.testingSince === undefined && !watch.failed && now - watch.helloAt >= patience) {
        watch.testingSince = now;
        watch.frameAt = undefined;
        this.provoke(port);
      } else if (watch.testingSince !== undefined && now - watch.testingSince >= holdMs / TESTS) {
        watch.testingSince = undefined;
        watch.helloAt = undefined;
        watch.silent = watch.frameAt === undefined;
      }
      if (watch.silent) watch.failed = peer.some((other) => other.nameif === nameif && other.receives);
    }
  }

  private provoke(port: string): void {
    const neighbours = this.fw.getArpService().entries().filter(({ entry }) => entry.iface === port).slice(-NEIGHBOURS_ASKED);
    for (const { address } of neighbours) this.fw.askWhoHas(address, port);
    if (neighbours.length === 0) this.fw.getIpv6().dataPlane().solicitNeighbors(port, NEIGHBOURS_ASKED);
  }
}
