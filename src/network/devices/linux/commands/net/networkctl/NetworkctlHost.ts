import { fnmatch } from '../../../fs/Glob';
import { emit, type ToolOutput } from '../../../kerberos/Krb5ToolOutput';
import type { IpInterfaceInfo } from '../../../LinuxIpCommand';
import { LOOPBACK_LINK } from '../../../net/LinkState';
import type { Netdev } from '../../../net/Netdev';
import type { SystemdPalette } from '../../../systemd/SystemdColors';
import type { TableCell } from '../../../systemd/SystemdTable';
import type { LinuxCommandContext } from '../../LinuxCommandContext';
import { ipCommandContext } from '../Ip';
import type { NetworkctlSettings } from './NetworkctlArguments';

const GLOB_CHARACTERS = /[*?[]/;
const KINDS_WITH_DEVTYPE: ReadonlySet<Netdev['kind']> = new Set(['bond', 'vlan', 'wireguard', 'ppp']);
const NETDEV_DRIVERS: Readonly<Record<Netdev['kind'], string | null>> = {
  bond: 'bonding', vlan: '802.1Q VLAN Support', dummy: 'dummy', veth: 'veth', wireguard: null, ppp: null, tun: 'tun',
};

export const NOT_AVAILABLE = 'n/a';

export interface NetworkctlRun {
  readonly ctx: LinuxCommandContext;
  readonly settings: Readonly<NetworkctlSettings>;
  readonly palette: SystemdPalette;
  readonly out: ToolOutput;
  readonly onTerminal: boolean;
  readonly networkdAbsence: string | null;
}

export interface DeviceProperties {
  readonly linkFile: string | null;
  readonly driver: string | null;
  readonly path: string | null;
  readonly vendor: string | null;
  readonly model: string | null;
}

export interface LinkInfo {
  readonly index: number;
  readonly name: string;
  readonly type: string;
  readonly netdev: Netdev | null;
  readonly ip: IpInterfaceInfo;
}

export function say(run: NetworkctlRun, message: string): false {
  emit(run.out, 'stderr', `${message}\n`);
  return false;
}

export function tableWidth({ ctx, onTerminal, settings }: NetworkctlRun): number {
  return onTerminal && !settings.pager && !settings.full ? ctx.executor.terminalColumns() : Number.POSITIVE_INFINITY;
}

export function plainCell(value: string, color = ''): TableCell {
  return { kind: 'text', value, color };
}

export function valueOrAbsent({ palette }: NetworkctlRun, value: string | undefined, color = ''): TableCell {
  return value === undefined || value === '' ? plainCell(NOT_AVAILABLE, palette.grey) : plainCell(value, color);
}

export function operationalColor({ palette }: NetworkctlRun, name: string | null, state: string | undefined): string {
  if (state === 'routable' || state === 'enslaved' || (name === LOOPBACK_LINK && state === 'carrier')) return palette.highlightGreen;
  return state === 'degraded' ? palette.highlightYellow : '';
}

export function setupColor({ palette }: NetworkctlRun, state: string): string {
  if (state === 'configured') return palette.highlightGreen;
  if (state === 'configuring') return palette.highlightYellow;
  return state === 'failed' || state === 'linger' ? palette.highlightRed : '';
}

export function onlineColor({ palette }: NetworkctlRun, state: string | undefined): string {
  if (state === 'online') return palette.highlightGreen;
  return state === 'partial' ? palette.highlightYellow : '';
}

export function devicePropertiesOf({ ctx }: NetworkctlRun, name: string): DeviceProperties {
  const netdev = ctx.net.netdevOf(name);
  const { adapters, pciBus } = ctx.executor.hardware;
  const adapter = netdev === null ? adapters.find((candidate) => candidate.name === name) : undefined;
  const device = adapter === undefined ? undefined : pciBus.bySlot(adapter.busInfo);
  return {
    linkFile: name === LOOPBACK_LINK ? null : ctx.netConfig.resolveNetworkdFiles(name).linkFile,
    driver: netdev === null ? adapter?.driver ?? null : NETDEV_DRIVERS[netdev.kind],
    path: adapter === undefined ? null : `pci-${adapter.busInfo}`,
    vendor: device?.vendorName ?? null,
    model: device?.deviceName ?? null,
  };
}

export function typeOf({ ctx }: NetworkctlRun, name: string): string {
  if (name === LOOPBACK_LINK) return 'loopback';
  const netdev = ctx.net.netdevOf(name);
  return netdev !== null && KINDS_WITH_DEVTYPE.has(netdev.kind) ? netdev.kind : 'ether';
}

export function selectLinks<T extends { readonly index: number; readonly name: string }>(run: NetworkctlRun, links: readonly T[], patterns: readonly string[]): T[] | null {
  if (patterns.length === 0) return [...links];
  const matched = new Set<string>();
  const selected = links.filter(({ index, name }) => {
    const pattern = patterns.find((candidate) => fnmatch(candidate, String(index))) ?? patterns.find((candidate) => fnmatch(candidate, name));
    if (pattern !== undefined) matched.add(pattern);
    return pattern !== undefined;
  });
  const missing = patterns.find((pattern) => !matched.has(pattern) && !GLOB_CHARACTERS.test(pattern));
  if (missing !== undefined) {
    say(run, `Interface "${missing}" not found.`);
    return null;
  }
  if (selected.length === 0) say(run, 'No interfaces matched.');
  return selected;
}

export function acquireLinks(run: NetworkctlRun, patterns: readonly string[]): LinkInfo[] | null {
  const { net } = run.ctx;
  const facts = ipCommandContext(run.ctx);
  const links = [...net.getPorts().keys()].flatMap((name): LinkInfo[] => {
    const ip = facts.getInterfaceInfo(name);
    return ip === null ? [] : [{ index: net.getIfIndex(name), name, type: typeOf(run, name), netdev: net.netdevOf(name), ip }];
  }).sort((a, b) => a.index - b.index);
  return selectLinks(run, links, patterns);
}

export function linkNamed({ net }: LinuxCommandContext, word: string): string | null {
  if (net.getPorts().has(word)) return word;
  return [...net.getPorts().keys()].find((name) => String(net.getIfIndex(name)) === word) ?? null;
}
