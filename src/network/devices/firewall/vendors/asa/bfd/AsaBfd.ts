import type { BfdAgent } from '@/network/bfd/BfdAgent';
import { DEFAULT_BFD_SLOW_TIMERS_MS, type BfdAuthenticationKey, type BfdTimers } from '@/network/bfd/types';
import { cidrPrefixLength, inSameSubnet } from '@/network/core/ip';
import { SubnetMask } from '@/network/core/types';
import type { BgpConfiguration } from '../../../routing/DynamicRoutingTypes';
import type { AsaFirewall } from '../AsaFirewall';

const DEFAULT_MULTIPLIER = 3;
const MICROSECONDS_PER_MILLISECOND = 1000;

export type AsaBfdHop = 'single-hop' | 'multi-hop';

export interface AsaBfdTemplateInterval {
  readonly microseconds: boolean;
  readonly both: boolean;
  readonly tx: number;
  readonly rx: number;
  readonly multiplier?: number;
}

export interface AsaBfdTemplate {
  readonly name: string;
  readonly hop: AsaBfdHop;
  interval?: AsaBfdTemplateInterval;
  authentication?: BfdAuthenticationKey;
  echo?: true;
}

export interface BfdSessionTemplate { readonly timers: BfdTimers; readonly authentication?: BfdAuthenticationKey; readonly echo: boolean }

export interface AsaBfdMap {
  readonly family: 'ipv4' | 'ipv6';
  readonly destination: string;
  readonly source: string;
  readonly template: string;
}

export interface AsaBfdInterface {
  timers?: BfdTimers;
  template?: string;
  echo?: true;
}

function templateTimers({ microseconds, tx, rx, multiplier }: AsaBfdTemplateInterval): BfdTimers {
  const unit = microseconds ? MICROSECONDS_PER_MILLISECOND : 1;
  return { txMs: tx / unit, rxMs: rx / unit, multiplier: multiplier ?? DEFAULT_MULTIPLIER };
}

const lengthOf = (prefix: string): number => cidrPrefixLength(prefix) ?? 0;

function covers(prefix: string, address: string): boolean {
  return inSameSubnet(address, prefix.split('/')[0], SubnetMask.fromCIDR(lengthOf(prefix)).toString());
}

export class AsaBfd {
  readonly templates = new Map<string, AsaBfdTemplate>();
  readonly maps: AsaBfdMap[] = [];
  readonly interfaces = new Map<string, AsaBfdInterface>();
  slowTimersMs = DEFAULT_BFD_SLOW_TIMERS_MS;

  constructor(private readonly fw: AsaFirewall) {}

  interfaceSettings(port: string): AsaBfdInterface {
    const held = this.interfaces.get(port) ?? {};
    this.interfaces.set(port, held);
    return held;
  }

  apply(): void {
    const { bfdTimers } = this.fw.dynamicRouting();
    const agent = this.fw.getBfdAgent();
    agent.setSlowTimers(this.slowTimersMs);
    for (const [port, held] of [...this.interfaces]) {
      const template = held.template === undefined ? undefined : this.usable(held.template, 'single-hop');
      const timers = template === undefined ? held.timers : templateTimers(template.interval!);
      if (timers === undefined) {
        bfdTimers.delete(port);
        agent.forgetInterface(port);
      } else {
        bfdTimers.set(port, timers);
        agent.setInterfaceAuthentication(port, template?.authentication);
        agent.setInterfaceEcho(port, (template ?? held).echo === true);
        agent.setInterfaceTimers(port, timers.txMs, timers.rxMs, timers.multiplier);
      }
      if (held.timers === undefined && held.template === undefined && held.echo === undefined) this.interfaces.delete(port);
    }
    if (this.fw.dynamicRouting().state.bgp !== undefined) this.fw.dynamicRouting().applyBgp();
    this.prune();
    this.fw.failover().refreshHealthCheck();
  }

  singleHopSession(name: string): BfdSessionTemplate | undefined {
    const template = this.usable(name, 'single-hop');
    return template === undefined ? undefined : { timers: templateTimers(template.interval!), authentication: template.authentication, echo: template.echo === true };
  }

  withMultihopPeers(config: BgpConfiguration): BgpConfiguration {
    if (this.maps.length === 0) return config;
    const wanted = this.fw.dynamicRouting().state.bgp?.neighbors;
    return { ...config, neighbours: config.neighbours.map((peer) => (
      peer.bfd !== true && wanted?.get(peer.ip)?.fallsOver === true && peer.shutdown !== true && this.multihopTo(peer.ip) !== undefined ? { ...peer, bfd: true } : peer
    )) };
  }

  watch(agent: BfdAgent, ip: string): void {
    const multihop = this.multihopTo(ip);
    const port = this.fw.egressInterfaceOf(ip);
    if (multihop !== undefined) agent.ensureMultihopSession(ip, multihop.source, { ...templateTimers(multihop.template.interval!), authentication: multihop.template.authentication });
    else if (port !== undefined && this.fw.dynamicRouting().bfdTimers.has(port)) agent.ensureSession(port, ip);
  }

  runs(): boolean { return this.maps.length > 0 || this.interfaces.size > 0; }

  prune(): void {
    const agent = this.fw.getBfdAgent();
    const wanted = this.fw.getRouting().getBgp().bfdNeighbours();
    for (const session of agent.listSessions()) {
      const multihop = this.multihopTo(session.neighborIp);
      const stillDue = wanted.includes(session.neighborIp) && (session.multihopSource === null ? multihop === undefined : multihop?.source === session.multihopSource);
      if (!stillDue) agent.removeSession(session.iface, session.neighborIp);
    }
  }

  private multihopTo(ip: string): { readonly source: string; readonly template: AsaBfdTemplate } | undefined {
    const port = this.fw.egressInterfaceOf(ip);
    const { ip: source, mask } = (port === undefined ? undefined : this.fw.getInterfaceTable().get(port)) ?? {};
    if (!source || !mask || inSameSubnet(ip, source, mask)) return undefined;
    const [map] = this.maps
      .filter((each) => each.family === 'ipv4' && covers(each.destination, ip) && covers(each.source, source))
      .sort((left, right) => lengthOf(right.destination) - lengthOf(left.destination) || lengthOf(right.source) - lengthOf(left.source));
    const template = map === undefined ? undefined : this.usable(map.template, 'multi-hop');
    return template === undefined ? undefined : { source, template };
  }

  private usable(name: string, hop: AsaBfdHop): AsaBfdTemplate | undefined {
    const template = this.templates.get(name);
    return template?.hop === hop && template.interval !== undefined ? template : undefined;
  }

  clearInterfaces(): void {
    for (const held of this.interfaces.values()) { held.timers = undefined; held.template = undefined; held.echo = undefined; }
    this.apply();
  }

  clear(): void {
    this.templates.clear();
    this.maps.length = 0;
    this.slowTimersMs = DEFAULT_BFD_SLOW_TIMERS_MS;
    this.clearInterfaces();
  }

  lines(): string[] {
    return [
      ...[...this.templates.values()].flatMap(({ name, hop, interval, authentication, echo }) => [
        `bfd-template ${hop} ${name}`,
        ...(interval === undefined ? [] : [[' interval', ...(interval.microseconds ? ['microseconds'] : []),
          ...(interval.both ? ['both', interval.tx] : ['min-tx', interval.tx, 'min-rx', interval.rx]), ...(interval.multiplier === undefined ? [] : ['multiplier', interval.multiplier])].join(' ')]),
        ...(authentication === undefined ? [] : [` authentication ${authentication.type} ${authentication.secret} key-id ${authentication.keyId}`]),
        ...(echo ? [' echo'] : []),
      ]),
      ...(this.slowTimersMs === DEFAULT_BFD_SLOW_TIMERS_MS ? [] : [`bfd slow-timers ${this.slowTimersMs}`]),
      ...this.maps.map(({ family, destination, source, template }) => `bfd map ${family} ${destination} ${source} ${template}`),
    ];
  }

  interfaceLines(port: string): string[] {
    const { timers, template, echo } = this.interfaces.get(port) ?? {};
    return [
      ...(timers === undefined ? [] : [` bfd interval ${timers.txMs} min_rx ${timers.rxMs} multiplier ${timers.multiplier}`]),
      ...(template === undefined ? [] : [` bfd template ${template}`]),
      ...(echo ? [' bfd echo'] : []),
    ];
  }
}
