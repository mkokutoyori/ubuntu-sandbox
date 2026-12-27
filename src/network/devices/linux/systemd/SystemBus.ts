export const BUS_DAEMON = 'org.freedesktop.DBus';

interface BusDaemon {
  readonly name: string;
  readonly unit: string | null;
}

export interface BusConnection {
  readonly unique: string;
  readonly pid: number;
  readonly names: readonly string[];
}

const CONNECTED_DAEMONS: readonly BusDaemon[] = [
  { name: 'org.freedesktop.network1', unit: 'systemd-networkd' }, { name: 'org.freedesktop.systemd1', unit: null },
  { name: 'org.freedesktop.resolve1', unit: 'systemd-resolved' }, { name: 'org.freedesktop.login1', unit: 'systemd-logind' },
];
const STARTED_ON_DEMAND = ['org.freedesktop.hostname1', 'org.freedesktop.locale1', 'org.freedesktop.timedate1'];
const INIT_PID = 1;

export const ACTIVATABLE_NAMES: readonly string[] = [BUS_DAEMON, ...CONNECTED_DAEMONS.map(({ name }) => name), ...STARTED_ON_DEMAND].sort();

export class SystemBus {
  private nextConnection = 0;
  private readonly known = new Map<string, { readonly unique: string; readonly pid: number }>();

  constructor(private readonly mainPidOf: (unit: string) => number | undefined) {}

  connectClient(): number {
    this.connections();
    return this.nextConnection++;
  }

  connections(): readonly BusConnection[] {
    return CONNECTED_DAEMONS.flatMap(({ name, unit }) => {
      const pid = unit === null ? INIT_PID : this.mainPidOf(unit);
      if (pid === undefined) {
        this.known.delete(name);
        return [];
      }
      const before = this.known.get(name);
      const connection = before?.pid === pid ? before : { unique: `:1.${this.nextConnection++}`, pid };
      this.known.set(name, connection);
      return [{ ...connection, names: [name] }];
    });
  }

  ownerOf(name: string): BusConnection | null {
    return this.connections().find((connection) => connection.unique === name || connection.names.includes(name)) ?? null;
  }

  isActivatable(name: string): boolean {
    return ACTIVATABLE_NAMES.includes(name);
  }
}

