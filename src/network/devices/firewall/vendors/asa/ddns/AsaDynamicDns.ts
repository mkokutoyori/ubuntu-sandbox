import type { DhcpClientFqdn } from '@/network/dhcp/types';
import type { DdnsRecord, DdnsSettings } from '../../../l3/FirewallDdns';
import type { AsaFirewall } from '../AsaFirewall';
import { nameLifetime } from '../dhcp/AsaDhcp';
import { AsaUrlTransfer } from '../files/AsaUrlTransfer';
import { parseRemoteFile, shownUrl, type RemoteFile } from '../files/AsaFileUrl';

const FQDN_SERVER_UPDATES = 0x01;
const FQDN_NO_UPDATE = 0x08;
const FIRST_HTTP_ERROR = 400;
const UNASSIGNED = '0.0.0.0';
const URL_ENDING = '?hostname=<h>&myip=<a>';
const NO_CONNECTION = 'Could not establish a connection to the server';
const SERVER_ERROR = 'Server error (Error response from server)';

export const DEFAULT_WEB_UPDATE_TYPE = 'both all';
export type AsaWebUpdateType = 'ipv4' | 'ipv6' | 'ipv6 all' | 'both' | 'both all';
export type AsaServerUpdates = 'both' | 'none' | 'unspecified';

export interface AsaUpdateInterval { readonly days: number; readonly hours: number; readonly minutes: number; readonly seconds: number }

export type AsaUpdateKind = { readonly by: 'ddns'; readonly both: boolean } | { readonly by: 'web'; readonly url: string };

export class AsaUpdateMethod {
  kind?: AsaUpdateKind;
  webType?: AsaWebUpdateType;
  interval?: AsaUpdateInterval;

  constructor(readonly name: string) {}

  intervalMs(): number {
    const { days = 0, hours = 0, minutes = 0, seconds = 0 } = this.interval ?? {};
    return (((days * 24 + hours) * 60 + minutes) * 60 + seconds) * 1000;
  }
}

export interface AsaWebAttempt {
  readonly at: number;
  readonly failure?: string;
  readonly fqdn: string;
  readonly addresses: readonly string[];
}

interface HeldRecords { readonly settings: DdnsSettings; readonly fqdn: string; readonly address: string; readonly records: readonly DdnsRecord[] }

class InterfaceUpdates {
  method?: AsaUpdateMethod;
  hostname?: string;
  serverUpdates?: AsaServerUpdates;
  settled?: string;
  failedIn?: string;
  held?: HeldRecords;
  lastWeb?: AsaWebAttempt;
  running = false;
  stopTimer?: () => void;

  forget(): void {
    this.stopTimer?.();
    Object.assign(this, { stopTimer: undefined, settled: undefined, failedIn: undefined, held: undefined, lastWeb: undefined });
  }

  idle(): boolean { return this.method === undefined && this.hostname === undefined && this.serverUpdates === undefined; }
}

export function webUpdateUrl(typed: string): RemoteFile | undefined {
  const file = parseRemoteFile(typed);
  if (file?.scheme !== 'https' || file.host === '' || file.user === undefined || file.password === undefined) return undefined;
  return file.path.endsWith(URL_ENDING) && file.path.length > URL_ENDING.length ? file : undefined;
}

export class AsaDynamicDns {
  readonly methods = new Map<string, AsaUpdateMethod>();
  private readonly interfaces = new Map<string, InterfaceUpdates>();
  private clientUpdates?: AsaServerUpdates;
  private webUpdates: Promise<void> = Promise.resolve();

  constructor(private readonly fw: AsaFirewall) {}

  watch(): void {
    this.fw.getDhcp().setClientFqdn((port) => this.clientFqdn(port));
    const mine = (deviceId: string): boolean => deviceId === this.fw.id;
    this.fw.getBus().subscribe('dhcp.lease.granted', ({ payload }) => { if (mine(payload.deviceId)) this.settle(); });
    this.fw.getBus().subscribe('port.link.up', ({ payload }) => { if (mine(payload.deviceId)) this.settle(); });
  }

  on(port: string): Readonly<Pick<InterfaceUpdates, 'method' | 'hostname' | 'serverUpdates' | 'lastWeb'>> | undefined { return this.interfaces.get(port); }

  configure(port: string, change: (updates: Pick<InterfaceUpdates, 'method' | 'hostname' | 'serverUpdates'>) => void): void {
    const updates = this.interfaces.get(port) ?? new InterfaceUpdates();
    const { method } = updates;
    change(updates);
    if (updates.method !== method) updates.forget();
    if (updates.idle()) this.interfaces.delete(port);
    else this.interfaces.set(port, updates);
  }

  methodChanged(method: AsaUpdateMethod): void {
    for (const updates of this.interfaces.values()) if (updates.method === method) updates.stopTimer?.();
    this.settle();
  }

  removeMethod(name: string): boolean {
    const method = this.methods.get(name);
    if (method === undefined) return false;
    this.methods.delete(name);
    for (const [port, updates] of this.interfaces) if (updates.method === method) this.configure(port, (held) => { held.method = undefined; });
    return true;
  }

  set requestedFromServers(updates: AsaServerUpdates | undefined) { this.clientUpdates = updates; }

  clientFqdn(port: string): DhcpClientFqdn | undefined {
    const asked = this.interfaces.get(port)?.serverUpdates ?? this.clientUpdates;
    if (asked === undefined) return undefined;
    return { flags: asked === 'both' ? FQDN_SERVER_UPDATES : asked === 'none' ? FQDN_NO_UPDATE : 0, name: this.fqdnOf(port) ?? this.fw.announcedName() };
  }

  settle(): void {
    if (this.interfaces.size === 0 || !this.fw.getIsPoweredOn() || !this.fw.failover().isActive()) return;
    for (const [port, updates] of this.interfaces) this.settleInterface(port, updates, false);
  }

  async webUpdatesSettled(): Promise<void> {
    let awaited: Promise<void> | undefined;
    while (awaited !== this.webUpdates) {
      awaited = this.webUpdates;
      await awaited;
    }
  }

  private fqdnOf(port: string): string | undefined {
    const hostname = this.interfaces.get(port)?.hostname;
    if (hostname === undefined || hostname.includes('.')) return hostname;
    return [hostname, this.fw.dnsDomain()].filter(Boolean).join('.');
  }

  private settleInterface(port: string, updates: InterfaceUpdates, due: boolean): void {
    const { method } = updates;
    const fqdn = this.fqdnOf(port);
    if (method?.kind === undefined || fqdn === undefined || !this.fw.interfaceForwards(port)) return;
    if (method.kind.by === 'web') this.updateByWeb(port, updates, method, method.kind.url, fqdn, due);
    else this.updateRecords(port, updates, method.kind.both ? ['A', 'PTR'] : ['A'], fqdn, due);
    if (updates.stopTimer === undefined || due) this.arm(port, updates, method.intervalMs());
  }

  private arm(port: string, updates: InterfaceUpdates, delayMs: number): void {
    updates.stopTimer?.();
    updates.stopTimer = undefined;
    if (delayMs === 0) return;
    const scheduler = this.fw.scheduler();
    const timer = scheduler.setTimeout(() => {
      updates.stopTimer = undefined;
      if (this.interfaces.get(port) !== updates || !this.fw.getIsPoweredOn()) return;
      if (this.fw.failover().isActive()) this.settleInterface(port, updates, true);
      if (updates.stopTimer === undefined && updates.method !== undefined) this.arm(port, updates, updates.method.intervalMs());
    }, delayMs);
    updates.stopTimer = () => { scheduler.clear(timer); updates.stopTimer = undefined; };
  }

  private address(port: string): string | undefined {
    const address = this.fw.failover().addressOf(port)?.active ?? this.fw.getInterfaceTable().get(port)?.ip;
    return address === undefined || address === UNASSIGNED ? undefined : address;
  }

  private environment(): string {
    const { routeLines } = this.fw.runningState();
    return [...this.fw.reachableDnsServers(), ...routeLines.map(({ network, mask, gateway }) => `${network}/${mask}/${gateway}`), this.fw.pki().peerVerifier().trustAnchors.length, ...this.fw.interfaceNames().filter((name) => this.fw.interfaceForwards(name))].join(' ');
  }

  private updateRecords(port: string, updates: InterfaceUpdates, records: readonly DdnsRecord[], fqdn: string, due: boolean): void {
    const address = this.address(port);
    const serverIp = this.fw.reachableDnsServers()[0];
    if (address === undefined || serverIp === undefined || !fqdn.includes('.')) return;
    const wanted = [serverIp, fqdn, address, ...records].join(' ');
    if (updates.settled === wanted && !due) return;
    const environment = this.environment();
    if (updates.failedIn === environment && !due) return;
    const ddns = this.fw.getDdns();
    const { held } = updates;
    const settings: DdnsSettings = { serverIp, ttl: nameLifetime(this.fw.dhcpService().lease(port)?.leaseDuration), auth: 'disable', keyName: '', key: '' };
    if (held !== undefined && updates.settled !== wanted) ddns.withdraw(held.settings, held.fqdn, held.address, held.records);
    const sent = ddns.register(settings, fqdn, address, settings.ttl, records);
    updates.held = sent ? { settings, fqdn, address, records } : undefined;
    updates.settled = sent ? wanted : undefined;
    updates.failedIn = sent ? undefined : environment;
  }

  private webAddresses(port: string, type: AsaWebUpdateType): readonly string[] {
    const [family, all] = type.split(' ');
    const v4 = this.address(port);
    const v6 = (this.fw.getPort(port)?.getIPv6Addresses() ?? []).filter(({ origin }) => origin !== 'link-local').map(({ address }) => address.toString());
    return [...(family === 'ipv6' || v4 === undefined ? [] : [v4]), ...(family === 'ipv4' ? [] : all === 'all' ? v6 : v6.slice(-1))];
  }

  private updateByWeb(port: string, updates: InterfaceUpdates, method: AsaUpdateMethod, url: string, fqdn: string, due: boolean): void {
    const addresses = this.webAddresses(port, method.webType ?? DEFAULT_WEB_UPDATE_TYPE);
    if (addresses.length === 0 || updates.running) return;
    const wanted = [url, fqdn, ...addresses].join(' ');
    const environment = this.environment();
    if (!due && (updates.settled === wanted || updates.failedIn === `${wanted} ${environment}`)) return;
    updates.running = true;
    const at = this.fw.now();
    const request = this.request(webUpdateUrl(url)!, fqdn, addresses).then((failure) => {
      updates.running = false;
      if (updates.method !== method) return;
      updates.lastWeb = { at, failure, fqdn, addresses };
      updates.settled = failure === undefined ? wanted : undefined;
      updates.failedIn = failure === undefined ? undefined : `${wanted} ${environment}`;
      this.settle();
    });
    this.webUpdates = Promise.all([this.webUpdates, request]).then(() => undefined);
  }

  private async request(target: RemoteFile, fqdn: string, addresses: readonly string[]): Promise<string | undefined> {
    const url = shownUrl(target).replace('<h>', fqdn).replace('<a>', addresses.join(','));
    this.fw.applyDnsConfiguration();
    const result = await new AsaUrlTransfer(this.fw).exchange({ url, credentials: { user: target.user!, password: target.password! } });
    if (!('failure' in result)) return undefined;
    return (result.status ?? 0) >= FIRST_HTTP_ERROR ? SERVER_ERROR : NO_CONNECTION;
  }

  forgetInterfaces(): void { for (const port of [...this.interfaces.keys()]) this.forgetInterface(port); }

  forgetInterface(port: string): void {
    this.interfaces.get(port)?.forget();
    this.interfaces.delete(port);
  }

  clearMethods(): void { for (const name of [...this.methods.keys()]) this.removeMethod(name); }

  clear(): void {
    this.clearMethods();
    this.forgetInterfaces();
    this.clientUpdates = undefined;
  }

  methodLines(): string[] {
    return [...this.methods.values()].flatMap(({ name, kind, webType, interval }) => [
      `ddns update method ${name}`,
      ...(kind === undefined ? [] : kind.by === 'web' ? [` web update-url ${kind.url}`] : [` ddns${kind.both ? ' both' : ''}`]),
      ...(webType === undefined || webType === DEFAULT_WEB_UPDATE_TYPE ? [] : [` web update-type ${webType}`]),
      ...(interval === undefined ? [] : [` interval maximum ${interval.days} ${interval.hours} ${interval.minutes} ${interval.seconds}`]),
      '!',
    ]);
  }

  clientLines(): string[] { return this.clientUpdates === undefined ? [] : [`dhcp-client update dns${serverWords(this.clientUpdates)}`]; }

  interfaceLines(port: string): string[] {
    const { method, hostname, serverUpdates } = this.interfaces.get(port) ?? {};
    return [
      ...(serverUpdates === undefined ? [] : [` dhcp client update dns${serverWords(serverUpdates)}`]),
      ...(hostname === undefined ? [] : [` ddns update hostname ${hostname}`]),
      ...(method === undefined ? [] : [` ddns update ${method.name}`]),
    ];
  }
}

function serverWords(updates: AsaServerUpdates): string { return updates === 'unspecified' ? '' : ` server ${updates}`; }
