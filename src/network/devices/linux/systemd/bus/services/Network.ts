import type { LinuxCommandContext } from '../../../commands/LinuxCommandContext';
import { readLinkState, readManagerState, type StateFile } from '../../../net/NetworkdStateFiles';
import { busError } from '../../BusError';
import { busLabel } from '../BusLabel';
import type { BusInterface, BusService } from '../BusObject';
import { NETWORK1_LINK, NETWORK1_MANAGER } from '../SystemdVtables';

const ROOT = '/org/freedesktop/network1';
const LINKS = `${ROOT}/link/`;
const NO_SUCH_LINK = 'org.freedesktop.network1.NoSuchLink';
const STATE_KEYS: Readonly<Record<string, string>> = {
  OperationalState: 'OPER_STATE', CarrierState: 'CARRIER_STATE', AddressState: 'ADDRESS_STATE', IPv4AddressState: 'IPV4_ADDRESS_STATE',
  IPv6AddressState: 'IPV6_ADDRESS_STATE', OnlineState: 'ONLINE_STATE', AdministrativeState: 'ADMIN_STATE',
};

const stateReader = (state: StateFile | null): BusInterface['read'] => (name) => (STATE_KEYS[name] === undefined || state === null ? undefined : state[STATE_KEYS[name]] ?? '');

export function networkBusService({ net, executor: { vfs } }: LinuxCommandContext): BusService {
  const links = [...net.getPorts().keys()].map((name) => ({ name, index: net.getIfIndex(name) })).sort((a, b) => a.index - b.index);
  const pathOf = (index: number): string => `${LINKS}${busLabel(String(index))}`;
  const manager: BusInterface = {
    name: 'org.freedesktop.network1.Manager', vtable: NETWORK1_MANAGER, read: stateReader(readManagerState(vfs)),
    methods: {
      ListLinks: () => [links.map(({ name, index }) => [index, name, pathOf(index)])],
      GetLinkByName: ([name]) => {
        const link = links.find((each) => each.name === name);
        return link === undefined ? busError(NO_SUCH_LINK, `Link ${name} not known`) : [link.index, pathOf(link.index)];
      },
      GetLinkByIndex: ([index]) => {
        const link = links.find((each) => each.index === index);
        return link === undefined ? busError(NO_SUCH_LINK, `Link ${index} not known`) : [link.name, pathOf(link.index)];
      },
    },
  };
  return {
    name: 'org.freedesktop.network1', paths: () => [ROOT, ...links.map(({ index }) => pathOf(index))],
    interfacesAt: (path) => {
      if (path === ROOT) return [manager];
      const link = links.find(({ index }) => pathOf(index) === path);
      return link === undefined ? null : [{ name: 'org.freedesktop.network1.Link', vtable: NETWORK1_LINK, read: stateReader(readLinkState(vfs, link.index)), methods: {} }];
    },
  };
}
