import type { LinuxCommandExecutor } from '../../../LinuxCommandExecutor';
import { ACTIVATABLE_NAMES, BUS_DAEMON, type BusConnection } from '../../SystemBus';
import { busError, type BusError } from '../../BusError';
import type { BusInterface, BusService } from '../BusObject';
import { vtableOf } from '../BusVtable';

const NAME_HAS_NO_OWNER = 'org.freedesktop.DBus.Error.NameHasNoOwner';
const PATH = '/org/freedesktop/DBus';
const DAEMON = vtableOf(`
  m|ListNames||as|u m|ListActivatableNames||as|u m|NameHasOwner|s|b|u m|GetNameOwner|s|s|u m|GetConnectionUnixUser|s|u|u m|GetConnectionUnixProcessID|s|u|u
  m|GetId||s|u s|NameOwnerChanged|sss s|NameLost|s s|NameAcquired|s
`);

export function daemonBusService({ systemBus, processMgr, identity }: LinuxCommandExecutor, self: BusConnection): BusService {
  const everyone = (): readonly BusConnection[] => [...systemBus.connections(), self];
  const owner = (name: string): BusConnection | null => (name === BUS_DAEMON ? { unique: BUS_DAEMON, pid: 1, names: [BUS_DAEMON] }
    : everyone().find((each) => each.unique === name || each.names.includes(name)) ?? null);
  const about = <T extends string | number>(name: string, what: string, answer: (connection: BusConnection) => T): readonly T[] | BusError => {
    const found = owner(name);
    return found === null ? busError(NAME_HAS_NO_OWNER, `Could not get ${what} of name '${name}': no such name`) : [answer(found)];
  };
  const daemon: BusInterface = {
    name: BUS_DAEMON, vtable: DAEMON, read: () => undefined,
    methods: {
      ListNames: () => [[BUS_DAEMON, ...everyone().flatMap(({ unique, names }) => [unique, ...names])]],
      ListActivatableNames: () => [[...ACTIVATABLE_NAMES]],
      NameHasOwner: ([name]) => [owner(name as string) !== null],
      GetNameOwner: ([name]) => about(name as string, 'owner', ({ unique }) => unique),
      GetConnectionUnixUser: ([name]) => about(name as string, 'UID', ({ pid }) => processMgr.get(pid)?.uid ?? self.pid),
      GetConnectionUnixProcessID: ([name]) => about(name as string, 'PID', ({ pid }) => pid),
      GetId: () => [identity.bootId.replace(/-/g, '')],
    },
  };
  return { name: BUS_DAEMON, paths: () => [PATH], interfacesAt: (path) => (path === PATH || path === '/' ? [daemon] : null) };
}
