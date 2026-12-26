import { IPAddress } from '@/network/core/types';
import type { NetbiosName } from '@/network/netbios/NetbiosNamePacket';
import type { NetbiosInterface, NetbiosNameService } from '@/network/netbios/NetbiosNameService';
import { netbiosNameOf } from '@/network/netbios/NetbiosNamePacket';

export interface NbtstatAdapter {
  readonly name: string;
  readonly address: string;
  readonly netbios: NetbiosInterface | null;
}

export interface NbtstatHost {
  readonly adapters: readonly NbtstatAdapter[];
  readonly names: readonly NetbiosName[];
  readonly service: Pick<NetbiosNameService, 'status' | 'resolve'>;
}

const USAGE = 'NBTSTAT [ [-a RemoteName] [-A IP address] [-c] [-n] [-r] [-R] [-RR] [-s] [-S] [interval] ]';
const HOST_NOT_FOUND = ['    Host not found.', ''];

function nameTable(title: string, names: readonly NetbiosName[]): string[] {
  return [
    title,
    '',
    '       Name               Type         Status',
    '    ---------------------------------------------',
    ...names.map(({ name, suffix, group }) =>
      `    ${netbiosNameOf(name).padEnd(15)}<${suffix.toString(16).toUpperCase().padStart(2, '0')}>  ${group ? 'GROUP ' : 'UNIQUE'}      Registered `),
  ];
}

function remoteTable(from: NetbiosInterface | null, targetOf: (from: NetbiosInterface) => IPAddress | null, service: NbtstatHost['service']): string[] {
  const target = from === null ? null : targetOf(from);
  const status = from === null || target === null ? null : service.status(from.address, target);
  if (status === null) return HOST_NOT_FOUND;
  return [
    ...nameTable('           NetBIOS Remote Machine Name Table', status.names),
    '', `    MAC Address = ${status.mac.toWindowsString()}`, '',
  ];
}

export function cmdNbtstat(args: string[], host: NbtstatHost): string {
  const render = (bodyOf: (adapter: NbtstatAdapter) => string[]): string => host.adapters.flatMap((adapter) => [
    '', `${adapter.name}:`, `Node IpAddress: [${adapter.address}] Scope Id: []`, '', ...bodyOf(adapter),
  ]).join('\n');
  const wanted = args[1];
  switch (args[0]?.replace(/^\//, '-')) {
    case '-n':
      return render(({ netbios }) => (netbios === null ? ['    No names in cache'] : nameTable('                NetBIOS Local Name Table', host.names)));
    case '-a':
      return wanted === undefined ? USAGE : render(({ netbios }) => remoteTable(netbios, (from) => host.service.resolve(from, wanted), host.service));
    case '-A': {
      const target = IPAddress.tryParse(wanted ?? '');
      return target === null ? USAGE : render(({ netbios }) => remoteTable(netbios, () => target, host.service));
    }
    default:
      return USAGE;
  }
}
