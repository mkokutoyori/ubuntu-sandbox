/**
 * Linux `ip` command — thin LinuxCommand wrapper around `executeIpCommand()`.
 *
 * The heavy lifting (parsing, formatting) stays in `LinuxIpCommand.ts`.
 * This file only bridges the `LinuxCommand` interface to `IpNetworkContext`.
 */

import { RoutingTableNames } from '../../network/RoutingTableNames';
import type { IpXfrmContext } from '../../xfrm/IpXfrmCommand';
import { selectIpv6SourceAddress } from '../../../../layers/internet/Ipv6Egress';
import { DEFAULT_QDISC_FALLBACK } from '../../LinuxIpv4Settings';
import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import type { LinuxNetKernel } from '../../LinuxNetKernel';
import {
  executeIpCommand,
  type IpNetworkContext,
  type IpInterfaceInfo,
  type IpRouteEntry,
  type IpNeighborEntry,
  type IpTunnelContext,
  type IpTunnelInfo,
  type IpLinkOpsContext,
  type IpMaddrContext,
  type IpRuleContext,
  type IpRuleInfo,
  type IpNetnsContext,
  netnsExecRequest,
  type NetnsExecResult,
} from '../../LinuxIpCommand';
import { IPAddress, SubnetMask, MACAddress, IPv6Address } from '../../../../core/types';
import { getNUDState, type HostPolicyRuleSpec } from '../../../EndHost';
import type { GreAgent } from '../../../../gre/GreAgent';
import { KERNEL_REFUSAL, refusedByTheKernel, refusedIpChange } from './IpPrivileges';
import { makeArgCompleter } from '../completionHelpers';

function buildTunnelCtx(greAgent: GreAgent): IpTunnelContext {
  return {
    addTunnel(name: string, local: string, remote: string, opts?: { key?: number; ttl?: number }): string {
      try {
        greAgent.addTunnel(name, local, remote, { key: opts?.key, ttl: opts?.ttl });
        return '';
      } catch (e) {
        return `Error: ${e instanceof Error ? e.message : String(e)}`;
      }
    },
    removeTunnel(name: string): string {
      if (!greAgent.getTunnel(name)) return `RTNETLINK answers: No such device`;
      greAgent.removeTunnel(name);
      return '';
    },
    listTunnels(): IpTunnelInfo[] {
      return greAgent.listTunnels().map(t => ({
        name: t.tunnelId, mode: 'gre', local: t.sourceIp, remote: t.destinationIp,
        key: t.key ?? undefined, ttl: t.ttl,
      }));
    },
  };
}

function interfaceTowardIpv6(net: LinuxNetKernel, nextHop: IPv6Address | null): string | null {
  for (const [name, port] of net.getPorts()) {
    if (!port.isIPv6Enabled()) continue;
    if (nextHop === null) return name;
    if (nextHop.isLinkLocal()) return name;
    for (const entry of port.getIPv6Addresses()) {
      if (entry.address.isInSameSubnet(nextHop, entry.prefixLength)) return name;
    }
  }
  return null;
}

function cidrToNetworkMask(cidr: string): { network: IPAddress; mask: SubnetMask } | null {
  const slashIdx = cidr.indexOf('/');
  if (slashIdx === -1) return null;
  try {
    const network = new IPAddress(cidr.slice(0, slashIdx));
    const mask = SubnetMask.fromCIDR(parseInt(cidr.slice(slashIdx + 1), 10));
    return { network, mask };
  } catch {
    return null;
  }
}

function buildRuleCtx(net: LinuxNetKernel): IpRuleContext {
  return {
    addRule(rule): string {
      const hostRule: HostPolicyRuleSpec = {
        priority: rule.priority, table: rule.table, fwmark: rule.fwmark, inverted: rule.inverted, suppressPrefixLength: rule.suppressPrefixLength,
      };
      if (rule.from) {
        const parsed = cidrToNetworkMask(rule.from);
        if (!parsed) return `Error: any valid prefix is expected rather than "${rule.from.replace(/\/32$/, '')}".`;
        hostRule.fromNetwork = parsed.network;
        hostRule.fromMask = parsed.mask;
      }
      if (rule.to) {
        const parsed = cidrToNetworkMask(rule.to);
        if (!parsed) return `Error: any valid prefix is expected rather than "${rule.to.replace(/\/32$/, '')}".`;
        hostRule.toNetwork = parsed.network;
        hostRule.toMask = parsed.mask;
      }
      net.addPolicyRule(hostRule);
      return '';
    },
    removeRule(priority: number): string {
      if (!net.removePolicyRule(priority)) return 'RTNETLINK answers: No such file or directory';
      return '';
    },
    listRules(): IpRuleInfo[] {
      return net.getPolicyRules().map(r => ({
        priority: r.priority,
        from: r.fromNetwork && r.fromMask ? `${r.fromNetwork}/${r.fromMask.toCIDR()}` : undefined,
        to: r.toNetwork && r.toMask ? `${r.toNetwork}/${r.toMask.toCIDR()}` : undefined,
        ...(r.fwmark === undefined ? {} : { fwmark: r.fwmark }),
        ...(r.inverted ? { inverted: true } : {}),
        ...(r.suppressPrefixLength === undefined ? {} : { suppressPrefixLength: r.suppressPrefixLength }),
        table: r.table,
      }));
    },
  };
}

export function defaultQdiscOf(vfs: { readFile(path: string): string | null }): string {
  return vfs.readFile('/proc/sys/net/core/default_qdisc')?.trim() || DEFAULT_QDISC_FALLBACK;
}

export function buildIpCtx(
  net: LinuxNetKernel,
  xfrm?: IpXfrmContext,
  greAgent?: GreAgent,
  linkOps?: IpLinkOpsContext,
  netns?: IpNetnsContext,
  maddr?: IpMaddrContext,
  currentUid: () => number = () => 0,
  defaultQdisc: () => string = () => DEFAULT_QDISC_FALLBACK,
): IpNetworkContext {
  return {
    routeLookupFacts(dest: IPAddress) {
      return { local: net.isLocalAddress(dest), uid: currentUid(), exception: net.routeException(dest) };
    },
    flushRouteCache(): string {
      if (currentUid() !== 0) return 'Cannot open "/proc/sys/net/ipv4/route/flush": Permission denied';
      net.flushRouteExceptions();
      return '';
    },
    // Any local port answers this: a port belongs to the machine that
    // owns it, so there is nothing further to inject.
    getLocalDevice(): object | null {
      for (const [, port] of net.getPorts()) {
        const owner = (port as unknown as { getOwner?: () => object | null }).getOwner?.();
        if (owner) return owner;
      }
      return null;
    },
    getInterfaceNames(): string[] {
      return [...net.getPorts().keys()];
    },
    getIfIndex(name: string): number {
      return net.getIfIndex(name);
    },
    getInterfaceInfo(name: string): IpInterfaceInfo | null {
      // `lo` était FABRIQUÉ ici, sans port derrière : la boucle se
      // décrivait mais n'existait pas, si bien qu'ajouter une adresse
      // dessus répondait `Cannot find device "lo"` sur la machine même
      // qui venait de l'afficher. C'est un port comme un autre
      // désormais, créé au démarrage par `createLoopbackPort()`.
      const port = net.getPorts().get(name);
      if (!port) return null;
      const ip = port.getIPAddress();
      const mask = port.getSubnetMask();
      const counters = port.getCounters();
      return {
        name: port.getName(),
        mac: port.getMAC().toString(),
        ip: ip ? ip.toString() : null,
        mask: mask ? mask.toString() : null,
        cidr: mask ? mask.toCIDR() : null,
        mtu: port.getMTU(),
        isUp: port.getIsUp(),
        isConnected: port.hasCarrier(),
        isDHCP: net.isDHCPConfigured(name),
        leaseRemainingSec: net.dhcpLeaseRemainingSec(name),
        carrierless: port.isCarrierless(),
        pointToPoint: port.isPointToPoint(),
        txQueueLen: port.getTxQueueLen(),
        qdisc: defaultQdisc(),
        promiscuous: port.isPromiscuous(),
        master: (this.getLocalDevice() as unknown as
          { bondOwning?(i: string): string | null } | null)
          ?.bondOwning?.(port.getName()) ?? null,
        counters: {
          framesIn: counters.framesIn,
          framesOut: counters.framesOut,
          bytesIn: counters.bytesIn,
          bytesOut: counters.bytesOut,
          errorsIn: counters.errorsIn,
          errorsOut: counters.errorsOut,
        },
        ipv6: port.getIPv6Addresses().map(entry => {
          const lifetimes = port.getIPv6Lifetimes(entry);
          const dynamic = lifetimes.valid !== null;
          return ({
          address: entry.address.toString().split('%')[0],
          prefixLength: entry.prefixLength,
          flags: [
            ...(entry.temporary === true ? ['temporary'] : []),
            ...(entry.deprecated === true ? ['deprecated'] : []),
            ...(dynamic ? ['dynamic'] : []),
            ...(entry.managesTemporary === true ? ['mngtmpaddr'] : []),
          ],
          validLft: lifetimes.valid,
          preferredLft: lifetimes.preferred,
          // `::1` est de portée HOST : elle ne quitte pas la machine,
          // exactement comme 127.0.0.1. Elle était annoncée `global`,
          // donc décrite comme routable.
          scope: entry.address.toString() === '::1' ? 'host' as const
            : entry.origin === 'link-local' ? 'link' as const : 'global' as const,
        }); }),
        secondaryIPs: port.getSecondaryIPs().map(e => ({ ip: e.ip.toString(), cidr: e.mask.toCIDR() })),
      };
    },
    addInterfaceIP(ifName: string, ip: IPAddress, cidr: number): string {
      const port = net.getPorts().get(ifName);
      if (!port) return `Cannot find device "${ifName}"`;
      try {
        const mask = SubnetMask.fromCIDR(cidr);
        if (!port.getIPAddress()) net.configureInterface(ifName, ip, mask);
        else net.addSecondaryInterfaceIP(ifName, ip, mask);
        return '';
      } catch (e) {
        return `Error: ${e instanceof Error ? e.message : String(e)}`;
      }
    },
    addInterfaceIPv6(ifName: string, addr: string, prefixLength: number): string {
      const port = net.getPorts().get(ifName);
      if (!port) return `Cannot find device "${ifName}"`;
      try {
        return net.configureIPv6Interface(ifName, new IPv6Address(addr), prefixLength)
          ? '' : 'RTNETLINK answers: Permission denied';
      } catch (e) {
        return `Error: ${e instanceof Error ? e.message : String(e)}`;
      }
    },
    removeInterfaceIPv6(ifName: string, addr: string): string {
      const port = net.getPorts().get(ifName);
      if (!port) return `Cannot find device "${ifName}"`;
      try {
        return net.removeIPv6Interface(ifName, new IPv6Address(addr))
          ? '' : 'RTNETLINK answers: Cannot assign requested address';
      } catch (e) {
        return `Error: ${e instanceof Error ? e.message : String(e)}`;
      }
    },
    removeInterfaceAddress(ifName: string, ip: IPAddress): string {
      const port = net.getPorts().get(ifName);
      if (!port) return `Cannot find device "${ifName}"`;
      if (port.getIPAddress()?.equals(ip)) { net.clearInterfaceIP(ifName); return ''; }
      if (port.getSecondaryIPs().some(e => e.ip.equals(ip))) { net.removeSecondaryInterfaceIP(ifName, ip); return ''; }
      return 'RTNETLINK answers: Cannot assign requested address';
    },
    addIPv6Route(prefix: string, prefixLength: number, gateway: string | null,
      dev: string | null, metric?: number): string {
      if (dev && !net.getPorts().get(dev)) return `Cannot find device "${dev}"`;
      try {
        const nextHop = gateway === null ? null : new IPv6Address(gateway);
        if (prefixLength === 0 && nextHop) { net.setDefaultGateway6(nextHop); return ''; }
        const iface = dev ?? interfaceTowardIpv6(net, nextHop);
        if (!iface) return 'RTNETLINK answers: Network is unreachable';
        net.addIPv6StaticRoute(
          new IPv6Address(prefix), prefixLength, nextHop, iface, metric ?? 0);
        return '';
      } catch (e) {
        return `Error: ${e instanceof Error ? e.message : String(e)}`;
      }
    },
    deleteIPv6Route(prefix: string, prefixLength: number, gateway: string | null): string {
      try {
        const nextHop = gateway === null ? null : new IPv6Address(gateway);
        return net.removeIPv6StaticRoute(new IPv6Address(prefix), prefixLength, nextHop)
          ? '' : 'RTNETLINK answers: No such process';
      } catch (e) {
        return `Error: ${e instanceof Error ? e.message : String(e)}`;
      }
    },
    ownsIPv6Address(address: string): boolean {
      const wanted = new IPv6Address(address);
      for (const port of net.getPorts().values()) if (port.hasIPv6Address(wanted)) return true;
      return false;
    },
    selectIPv6Source(iface: string, destination: string): string | null {
      const port = net.getPorts().get(iface);
      if (!port) return null;
      return selectIpv6SourceAddress(port, new IPv6Address(destination))?.toString().split('%')[0] ?? null;
    },
    getIPv6RoutingTable() {
      return net.getIPv6RoutingTable().map(r => ({
        prefix: r.prefix.toString(),
        prefixLength: r.prefixLength,
        nextHop: r.nextHop ? r.nextHop.toString().split('%')[0] : null,
        iface: r.iface,
        type: r.type,
        ...(r.learnedFrom === undefined ? {} : { proto: r.learnedFrom }),
        metric: r.metric,
        ...(r.expiresInMs === undefined ? {} : { expiresInMs: r.expiresInMs }),
        ...(r.preference === undefined ? {} : { preference: r.preference }),
      }));
    },
    configureInterface(ifName: string, ip: IPAddress, cidr: number): string {
      const port = net.getPorts().get(ifName);
      if (!port) return `Cannot find device "${ifName}"`;
      try {
        const mask = SubnetMask.fromCIDR(cidr);
        net.configureInterface(ifName, ip, mask);
        return '';
      } catch (e) {
        return `Error: ${e instanceof Error ? e.message : String(e)}`;
      }
    },
    removeInterfaceIP(ifName: string): string {
      const port = net.getPorts().get(ifName);
      if (!port) return `Cannot find device "${ifName}"`;
      net.clearInterfaceIP(ifName);
      return '';
    },
    getRoutingTable(tableId?: number): IpRouteEntry[] {
      const table = net.getRoutingTableFor(tableId ?? 254);
      return table.map(r => ({
        network: r.network.toString(),
        cidr: r.mask.toCIDR(),
        nextHop: r.nextHop ? r.nextHop.toString() : null,
        iface: r.iface,
        type: r.type,
        metric: r.metric,
        isDHCP: net.isDHCPConfigured(r.iface),
        srcIp: r.type === 'connected'
          ? (r.preferredSource ?? net.getPorts().get(r.iface)?.getIPAddress())?.toString()
          : r.preferredSource?.toString(),
        linkdown: r.linkdown,
        protocol: r.protocol,
      }));
    },
    addDefaultRoute(gateway: IPAddress, metric?: number, mode: 'add' | 'append' | 'replace' = 'add'): string {
      if (!net.gatewayReachable(gateway)) return 'Error: Nexthop has invalid gateway.';
      return net.addDefaultRouteEntry(gateway, metric ?? 0, mode) ? '' : 'RTNETLINK answers: File exists';
    },
    addStaticRoute(
      network: IPAddress,
      cidr: number,
      gateway: IPAddress,
      metric?: number,
      routeOpts?: { allowDuplicate?: boolean; table?: number },
    ): string {
      try {
        const mask = SubnetMask.fromCIDR(cidr);
        if (!network.networkAddress(mask).equals(network)) {
          return `Error: an inet prefix is expected rather than "${network.toString()}/${cidr}".`;
        }
        const wantedMetric = metric ?? 0;
        const tableId = routeOpts?.table ?? 254;
        if (!routeOpts?.allowDuplicate) {
          const duplicate = net.getRoutingTableFor(tableId).some(
            r => r.network.toString() === network.toString()
              && r.mask.toCIDR() === cidr
              && r.metric === wantedMetric
              && (r.nextHop ? r.nextHop.toString() === gateway.toString() : false));
          if (duplicate) return 'RTNETLINK answers: File exists';
        }
        if (!net.addStaticRouteToTable(tableId, network, mask, gateway, wantedMetric)) {
          return 'RTNETLINK answers: Network is unreachable';
        }
        return '';
      } catch (e) {
        return `Error: ${e instanceof Error ? e.message : String(e)}`;
      }
    },
    addDeviceRoute(network: IPAddress, cidr: number, iface: string, table?: number): string {
      try {
        const mask = SubnetMask.fromCIDR(cidr);
        if (!network.networkAddress(mask).equals(network)) {
          return `Error: an inet prefix is expected rather than "${network.toString()}/${cidr}".`;
        }
        if (!net.addDeviceRouteToTable(table ?? 254, network, mask, iface, 0)) {
          return `Cannot find device "${iface}"`;
        }
        return '';
      } catch (e) {
        return `Error: ${e instanceof Error ? e.message : String(e)}`;
      }
    },
    stampRouteProtocol(network, cidr, table, protocol): void {
      net.stampRouteProtocol(table, network, SubnetMask.fromCIDR(cidr), protocol);
    },
    deleteDefaultRoute(filter: { nextHop?: IPAddress; metric?: number } = {}): string {
      return net.removeDefaultRouteEntry(filter) ? '' : 'RTNETLINK answers: No such process';
    },
    deleteRoute(
      network: IPAddress,
      cidr: number,
      filter?: { nextHop?: IPAddress | null; metric?: number; table?: number },
    ): string {
      try {
        const mask = SubnetMask.fromCIDR(cidr);
        if (!net.removeRouteFromTable(filter?.table ?? 254, network, mask, filter)) {
          return 'RTNETLINK answers: No such process';
        }
        return '';
      } catch (e) {
        return `Error: ${e instanceof Error ? e.message : String(e)}`;
      }
    },
    resolveRouteWithRules(dest: IPAddress, from: IPAddress | null) {
      const r = net.resolveRouteFromTable(dest, from);
      return r ? { iface: r.iface, nextHopIP: r.nextHopIP.toString(), table: r.table, source: r.source?.toString() } : null;
    },
    getNeighborTable(): IpNeighborEntry[] {
      const entries: IpNeighborEntry[] = [];
      for (const [ip, entry] of net.getArpTable()) {
        entries.push({
          ip,
          mac: entry.mac.toString(),
          iface: entry.iface,
          state: getNUDState(entry),
        });
      }
      return entries;
    },
    getNeighborTable6(): IpNeighborEntry[] {
      return [...net.getNeighborCache()].map(([ip, entry]) => ({
        ip,
        mac: entry.mac.toString(),
        iface: entry.iface,
        state: entry.state.toUpperCase(),
        router: entry.isRouter,
      }));
    },
    addNeighbor(ip: IPAddress, mac: MACAddress, ifName: string): string {
      const port = net.getPorts().get(ifName);
      if (!port) return 'RTNETLINK answers: No such device';
      net.addStaticARP(ip, mac, ifName);
      return '';
    },
    deleteNeighbor(ip: IPAddress, ifName: string): string {
      const port = net.getPorts().get(ifName);
      if (!port) return 'RTNETLINK answers: No such device';
      const removed = net.deleteARP(ip);
      if (!removed) return 'RTNETLINK answers: No such file or directory';
      return '';
    },
    flushNeighbors(ifName?: string): string {
      for (const [ip, entry] of net.getArpTable()) {
        if (entry.type === 'static') continue;
        if (ifName && entry.iface !== ifName) continue;
        net.deleteARP(new IPAddress(ip));
      }
      return '';
    },
    setInterfaceUp(ifName: string): string {
      const port = net.getPorts().get(ifName);
      if (!port) return `Cannot find device "${ifName}"`;
      net.setInterfaceAdmin(ifName, true);
      return '';
    },
    setInterfaceDown(ifName: string): string {
      const port = net.getPorts().get(ifName);
      if (!port) return `Cannot find device "${ifName}"`;
      net.setInterfaceAdmin(ifName, false);
      return '';
    },
    setInterfaceMac(ifName: string, mac: string): string {
      const port = net.getPorts().get(ifName);
      if (!port) return `Cannot find device "${ifName}"`;
      try {
        port.setMAC(new MACAddress(mac));
      } catch {
        return `Error: argument "${mac}" is wrong: "address" is invalid lladdr.`;
      }
      net.announceInterfaceAddresses(ifName);
      return '';
    },
    setInterfaceTxQueueLen(ifName: string, n: number): string {
      const port = net.getPorts().get(ifName);
      if (!port) return `Cannot find device "${ifName}"`;
      port.setTxQueueLen(n);
      return '';
    },
    setInterfacePromiscuous(ifName: string, on: boolean): string {
      const port = net.getPorts().get(ifName);
      if (!port) return `Cannot find device "${ifName}"`;
      port.setPromiscuous(on);
      return '';
    },
    setInterfaceMTU(ifName: string, mtu: number): string {
      const port = net.getPorts().get(ifName);
      if (!port) return `Cannot find device "${ifName}"`;
      try {
        port.setMTU(mtu);
        return '';
      } catch (e) {
        return `Error: ${e instanceof Error ? e.message : String(e)}`;
      }
    },
    xfrm,
    tunnel: greAgent ? buildTunnelCtx(greAgent) : undefined,
    linkOps,
    rule: buildRuleCtx(net),
    netns,
    maddr,
  };
}

export function ipCommandContext(ctx: LinuxCommandContext): ReturnType<typeof buildIpCtx> {
  return {
    ...buildIpCtx(ctx.net, ctx.xfrm, ctx.greAgent, ctx.linkOps, ctx.netns, ctx.maddr,
      () => ctx.executor.userMgr.currentUid, () => defaultQdiscOf(ctx.executor.vfs)),
    routingTableNames: () => RoutingTableNames.readFrom(ctx.executor.vfs),
  };
}

export const ipCommand: LinuxCommand = {
  name: 'ip',
  needsNetworkContext: true,
  usage: 'ip [ OPTIONS ] OBJECT { COMMAND | help }',
  complete: makeArgCompleter({
    firstWords: ['address', 'addr', 'link', 'maddr', 'route', 'neigh', 'neighbor',
      'rule', 'tunnel', 'netns', 'xfrm'],
    wordsAfter: {
      addr: ['show', 'add', 'del', 'flush'],
      address: ['show', 'add', 'del', 'flush'],
      maddr: ['show', 'add', 'del'],
      link: ['show', 'set'],
      route: ['show', 'add', 'del', 'get', 'flush'],
      neigh: ['show', 'add', 'del', 'flush'],
      neighbor: ['show', 'add', 'del', 'flush'],
      rule: ['show', 'add', 'del'],
      tunnel: ['show', 'add', 'del'],
    },
    interfacesAfter: ['dev'],
  }),
  readsStdin: true,
  run(ctx: LinuxCommandContext, args: string[], stdin?: string): Promise<string> | string {
    const refusal = refusalFor(ctx, args);
    if (refusal !== null) return refusal;
    const request = netnsExecRequest(args);
    if (request && ctx.netns) {
      return ctx.netns.exec(request.name, request.command, stdin).then((result) => [result.output, result.stderr].filter((text) => text).join('\n'));
    }
    return runIp(ctx, args);
  },
  runWithStatusSync(ctx: LinuxCommandContext, args: string[], stdin?: string): NetnsExecResult {
    const refusal = refusalFor(ctx, args);
    if (refusal !== null) return { output: refusal, exitCode: ipExitStatus(refusal) };
    const request = netnsExecRequest(args);
    if (request && ctx.netns) return ctx.netns.execSync(request.name, request.command, stdin);
    const output = runIp(ctx, args);
    return { output, exitCode: ipExitStatus(output) };
  },
  async runWithStatus(ctx: LinuxCommandContext, args: string[], stdin?: string): Promise<NetnsExecResult> {
    const refusal = refusalFor(ctx, args);
    if (refusal !== null) return { output: refusal, exitCode: ipExitStatus(refusal) };
    const request = netnsExecRequest(args);
    if (request && ctx.netns) return ctx.netns.exec(request.name, request.command, stdin);
    const output = runIp(ctx, args);
    return { output, exitCode: ipExitStatus(output) };
  },
};

function refusalFor(ctx: LinuxCommandContext, args: readonly string[]): string | null {
  if (ctx.executor.holdsCapability('CAP_NET_ADMIN')) return null;
  const refusal = refusedIpChange(args, {
    hasDevice: (name) => ctx.net.getPorts().has(name),
    hasNamespace: (name) => ctx.netns?.list().includes(name) === true,
  });
  if (refusal !== KERNEL_REFUSAL) return refusal;
  return refusedByTheKernel(ipCommandContext(ctx), (guarded) => executeIpCommand(guarded, [...args], ctx.outputPiped === true));
}

function runIp(ctx: LinuxCommandContext, args: string[]): string {
  const ipCtx = ipCommandContext(ctx);
  // Seul `-c=auto` consulte ce drapeau ; les autres formes de `-c`
  // tranchent d'elles-mêmes.
  return executeIpCommand(ipCtx, args, ctx.outputPiped === true);
}

const IP_FAILURES: ReadonlyArray<readonly [RegExp, number]> = [
  [/^Object ".*" is unknown/, 1],
  [/^Command ".*" is unknown/, 255],
  [/^Option ".*" is unknown/, 255],
  [/^Error: any valid prefix is expected/, 1],
  [/^Error: either ".*" is duplicate/, 255],
  [/^Error: argument ".*" is wrong: /, 255],
  [/^Cannot find device /, 1],
  [/^Device ".*" does not exist\./, 1],
  [/^Not enough information: "dev" argument is required\./, 1],
  [/^Cannot open network namespace /, 255],
  [/^Cannot create namespace file /, 255],
  [/^mkdir \/var\/run\/netns failed: /, 255],
  [/^setting the network namespace /, 255],
  [/^Cannot remove namespace file /, 255],
  [/^No netns name specified$/, 255],
  [/^Usage: ip xfrm /, 255],
  [/^Command line is not complete\. Try option "help"$/, 255],
  [/^Error: argument ".*" is required$/, 255],
  [/^Error: duplicate ".*": /, 255],
  [/^Error: (esn flag set|replay-window \()/, 255],
  [/^Not enough information: (ID|DIR|either SELECTOR or INDEX) is required/, 1],
  [/^ALGO(-TYPE values?)? .* with XFRM-PROTO value /, 1],
  [/^SPI value is too large with XFRM-PROTO value /, 1],
  [/^"(sport|type)" and "(dport|code)" are invalid with PROTO value /, 1],
  [/^No command specified$/, 255],
  [/^Invalid netns name /, 255],
  [/^Usage:\tip netns list$/, 255],
  [/^RTNETLINK answers: /, 2],
];

function ipExitStatus(output: string): number {
  const first = output.split('\n')[0];
  return IP_FAILURES.find(([pattern]) => pattern.test(first))?.[1] ?? 0;
}
