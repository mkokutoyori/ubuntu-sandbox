/**
 * RouterRIPEngine — thin Adapter binding the reactive RIPv2 engine
 * (`src/network/rip/RIPEngine`) to a Router's ports and RIB.
 *
 * Historically this file carried a full copy of the RIP protocol
 * logic with native `setTimeout` timers, duplicating ~350 lines of
 * `rip/RIPEngine.ts` minus its reactive plumbing. It is now a pure
 * seam: port/RIB callbacks in, the single real engine underneath —
 * one source of truth for RFC 2453 behaviour (multicast updates,
 * split horizon, triggered updates, timers).
 */

import { ADMINISTRATIVE_DISTANCE } from '../../core/constants';
import {
  IPAddress, SubnetMask, RIPPacket, EthernetFrame, MACAddress, IPv4Packet,
} from '../../core/types';
import type { Port } from '../../hardware/Port';
import type { IEventBus } from '@/events/EventBus';
import type { IScheduler } from '@/events/Scheduler';
import {
  RIPEngine, type RIPConfig, type RIPRedistSource, type RIPRouteEntry_RIB,
} from '../../rip/RIPEngine';
import type { RouteEntry } from '../Router';
import type { IosRoutePoliciesOnInterfaces } from './policy/iosInterfacePolicies';

export type { RIPConfig } from '../../rip/RIPEngine';
export type RIPRedistSourceArg = RIPRedistSource;

/** Interface to access router state needed by RIP */
export interface RIPRouterContext {
  readonly id: string;
  readonly name: string;
  getPorts(): Map<string, Port>;
  getRoutingTable(): RouteEntry[];
  isInterfaceUsable?(iface: string): boolean;
  sendIpv4ArpAware?(iface: string, packet: IPv4Packet, nextHop: IPAddress): void;
  evaluateRoutePolicy?(name: string, network: IPAddress, mask: SubnetMask): 'permit' | 'deny' | null;
  setRoutingTable(table: RouteEntry[]): void;
  pushRoute(route: RouteEntry): void;
  getMonotonicClockMs(): number;
  sendFrame(iface: string, frame: EthernetFrame): void;
  getRipVersion?(): 1 | 2;
  defaultPreference?(): number;
  ripRoutePolicies?(): IosRoutePoliciesOnInterfaces | null;
  getInterfaceRipAuth?(iface: string): { mode: 'md5' | 'text'; keyId: number; key: string } | null;
  getInterfaceRipAcceptAuth?(iface: string, keyId: number): { mode: 'md5' | 'text'; keyId: number; key: string } | null;
  /** Optional reactive overrides (multi-topology tests). */
  getBus?(): IEventBus;
  getScheduler?(): IScheduler;
}

export class RouterRIPEngine {
  private readonly engine: RIPEngine;

  constructor(private readonly ctx: RIPRouterContext) {
    this.engine = new RIPEngine(ctx.id, ctx.name, {
      getPortIP: (n) => ctx.getPorts().get(n)?.getIPAddress() ?? null,
      getPortMask: (n) => ctx.getPorts().get(n)?.getSubnetMask() ?? null,
      getPortMAC: (n) =>
        ctx.getPorts().get(n)?.getMAC() ?? MACAddress.broadcast(),
      getPortNames: () => [...ctx.getPorts().keys()],
      sendFrame: (n, frame) => { ctx.sendFrame(n, frame); return true; },
      getRoutingTable: () => ctx.getRoutingTable(),
      installRoute: (route) => ctx.pushRoute(route as RouteEntry),
      removeRoute: (network, mask) => this.removeFromRib(network, mask),
      updateRoute: (network, mask, route) =>
        this.updateInRib(network, mask, route),
      getRipVersion: () => ctx.getRipVersion?.() ?? 2,
      defaultPreference: () => ctx.defaultPreference?.() ?? ADMINISTRATIVE_DISTANCE.RIP,
      sendIpv4ArpAware: ctx.sendIpv4ArpAware
        ? (iface, packet, nextHop) => ctx.sendIpv4ArpAware!(iface, packet, nextHop)
        : undefined,
      isInterfaceUsable: ctx.isInterfaceUsable
        ? (iface) => ctx.isInterfaceUsable!(iface)
        : undefined,
      getInterfaceAuth: ctx.getInterfaceRipAuth
        ? (iface) => ctx.getInterfaceRipAuth!(iface)
        : undefined,
      getInterfaceAcceptAuth: ctx.getInterfaceRipAcceptAuth
        ? (iface, keyId) => ctx.getInterfaceRipAcceptAuth!(iface, keyId)
        : undefined,
      permitsRoute: (direction, iface, network, mask, source) => ctx.ripRoutePolicies?.()?.permits(direction, iface, network.toString(), mask.toCIDR(), source) !== false,
      metricOffset: (direction, iface, network, mask) => ctx.ripRoutePolicies?.()?.offset(direction, iface, network.toString(), mask.toCIDR()) ?? 0,
      evaluateRoutePolicy: ctx.evaluateRoutePolicy
        ? (name, network, mask) => ctx.evaluateRoutePolicy!(name, network, mask)
        : undefined,
    });
    if (ctx.getBus) this.engine.setEventBus(ctx.getBus());
    if (ctx.getScheduler) this.engine.setScheduler(ctx.getScheduler());
  }

  enable(config?: Partial<RIPConfig>): void {
    if (config) this.engine.configure(config);
    if (!this.engine.isRunning()) this.engine.start();
  }

  disable(): void {
    if (!this.engine.isRunning()) return;
    this.engine.stop();
    this.ctx.setRoutingTable(
      this.ctx.getRoutingTable().filter((r) => r.type !== 'rip'));
  }

  isEnabled(): boolean { return this.engine.isRunning(); }

  setScheduler(scheduler: import('@/events/Scheduler').IScheduler | null): void {
    this.engine.setScheduler(scheduler);
  }

  getConfig(): RIPConfig { return this.engine.getConfig(); }

  getRoutes(): ReturnType<RIPEngine['getRoutes']> {
    return this.engine.getRoutes();
  }

  onInterfaceDown(iface: string, port?: Port): void {
    const ip = port?.getIPAddress();
    const mask = port?.getSubnetMask();
    this.engine.onInterfaceDown(
      iface,
      ip && mask ? ip.networkAddress(mask) : undefined,
      mask ?? undefined,
    );
  }

  getUpdateSources(): Map<string, number> {
    return this.engine.getUpdateSources();
  }

  followScheduler(): void {
    this.engine.followScheduler();
  }

  advertiseNetwork(network: IPAddress, mask: SubnetMask): void {
    this.engine.advertiseNetwork(network, mask);
  }

  withdrawNetwork(network: IPAddress): void {
    this.engine.withdrawNetwork(network);
  }

  configure(config: Partial<RIPConfig>): void {
    this.engine.configure(config);
  }

  setPassiveInterface(iface: string): void {
    this.engine.setPassiveInterface(iface);
  }

  setInterfaceSplitHorizon(iface: string, on: boolean | null): void {
    this.engine.setInterfaceSplitHorizon(iface, on);
  }

  splitHorizonOn(iface: string): boolean {
    return this.engine.splitHorizonOn(iface);
  }

  removePassiveInterface(iface: string): void {
    this.engine.removePassiveInterface(iface);
  }

  setPreference(preference: number | undefined): void {
    this.engine.setPreference(preference);
  }

  setRedistribution(source: RIPRedistSource, metric?: number, routePolicy?: string): void {
    this.engine.setRedistribution(source, metric, routePolicy);
  }

  removeRedistribution(source: RIPRedistSource): void {
    this.engine.removeRedistribution(source);
  }

  setDefaultMetric(metric: number | null): void {
    this.engine.setDefaultMetric(metric);
  }

  setDefaultInformationOriginate(on: boolean): void {
    this.engine.setDefaultInformationOriginate(on);
  }

  /** Handle an incoming RIP packet (from the Router's local delivery). */
  processPacket(inPort: string, srcIP: IPAddress, ripPkt: RIPPacket): void {
    this.engine.processPacket(inPort, srcIP, ripPkt);
  }

  // ── RIB mutation seams ────────────────────────────────────────────

  private removeFromRib(network: IPAddress, mask: SubnetMask): void {
    this.ctx.setRoutingTable(this.ctx.getRoutingTable().filter((r) =>
      !(r.type === 'rip' && r.network.equals(network)
        && r.mask.toCIDR() === mask.toCIDR())));
  }

  private updateInRib(
    network: IPAddress, mask: SubnetMask, route: RIPRouteEntry_RIB,
  ): void {
    const table = this.ctx.getRoutingTable();
    const idx = table.findIndex((r) =>
      r.type === 'rip' && r.network.equals(network)
      && r.mask.toCIDR() === mask.toCIDR());
    if (idx >= 0) table[idx] = { ...route as RouteEntry, installedAt: this.ctx.getMonotonicClockMs() };
  }
}
