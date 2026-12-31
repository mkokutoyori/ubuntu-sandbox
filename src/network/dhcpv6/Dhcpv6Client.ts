import type { IScheduler, TimerHandle } from '@/events/Scheduler';
import { IPv6Address, type IPAddress } from '../core/types';
import type { Port } from '../hardware/Port';
import {
  DHCPv6Packet, DHCPV6_IRT_DEFAULT, DHCPV6_IRT_INFINITY, DHCPV6_IRT_MINIMUM, DHCPV6_LIFETIME_INFINITY, DHCPV6_OPTION, DHCPV6_SERVICE_CODES, DHCPV6_STATUS,
  type DHCPv6IAPrefix, type Dhcpv6ServiceInformation,
} from './DHCPv6Packet';
import { verifyReconfigure } from './Dhcpv6Reconfigure';
import type { DHCPv6MessageType } from './types';

const FIRST_SOLICIT_RETRY_SECONDS = 1;
const LONGEST_SOLICIT_RETRY_SECONDS = 3600;
const SHORTEST_TIMER_SECONDS = 1;
const HIGHEST_TRANSACTION_ID = 0xffffff;

export interface Dhcpv6ReceivedConfiguration {
  readonly dnsServers: readonly string[];
  readonly domainList: readonly string[];
  readonly services: Dhcpv6ServiceInformation;
  readonly informationRefreshTime: number;
}

export interface Dhcpv6ClientLease {
  serverDuid: string;
  iaid: number;
  address: string | null;
  prefix: { prefix: string; prefixLength: number } | null;
  t1: number;
  t2: number;
  preferredLifetime: number;
  validLifetime: number;
  serverUnicast: string | null;
  reconfigureKey: string | null;
  serverAddress: string;
  preference: number;
  obtainedAt: number;
  configuration: Dhcpv6ReceivedConfiguration;
}

export interface Dhcpv6InformationState {
  serverDuid: string;
  refreshSeconds: number;
  reconfigureKey: string | null;
}

export interface Dhcpv6LeaseRequest {
  readonly rapidCommit?: boolean;
  readonly prefixDelegation?: boolean;
  readonly addressless?: boolean;
  readonly hints?: ReadonlyArray<{ readonly prefix: string; readonly prefixLength: number }>;
}

export interface Dhcpv6ClientStatistics {
  readonly sent: ReadonlyMap<DHCPv6MessageType, number>;
  readonly received: ReadonlyMap<DHCPv6MessageType, number>;
  readonly retransmitted: number;
  readonly invalid: number;
}

export interface Dhcpv6ClientHost {
  duid?(): string;
  port(iface: string): Port | undefined;
  listen(): void;
  transmit(iface: string, message: DHCPv6Packet, unicastTo: string | null): void;
  scheduler(): IScheduler;
  configured(iface: string, dnsServers: readonly string[], domainName: string | null): void;
  leaseChanged?(iface: string): void;
}

export interface Dhcpv6ClientProfile {
  readonly assignedPrefixLength: number;
  readonly iaid: (iface: string) => number;
  readonly maintainsLease: boolean;
}

const HOST_PROFILE: Dhcpv6ClientProfile = { assignedPrefixLength: 64, iaid: () => 1, maintainsLease: false };

interface Received { readonly message: DHCPv6Packet; readonly source: string }

interface Tally { sent: Map<DHCPv6MessageType, number>; received: Map<DHCPv6MessageType, number>; retransmitted: number; invalid: number }

type LeaseOutcome = 'extended' | 'lost' | 'unchanged';

const emptyTally = (): Tally => ({ sent: new Map(), received: new Map(), retransmitted: 0, invalid: 0 });
const bump = (counts: Map<DHCPv6MessageType, number>, type: DHCPv6MessageType): void => { counts.set(type, (counts.get(type) ?? 0) + 1); };
const unleased = ({ prefix, prefixLength }: { readonly prefix: string; readonly prefixLength: number }): DHCPv6IAPrefix => (
  { prefix, prefixLength, preferredLifetime: 0, validLifetime: 0 });

export class Dhcpv6Client {
  private readonly pending = new Map<string, number>();
  private readonly inbox = new Map<string, Received[]>();
  private readonly leases = new Map<string, Dhcpv6ClientLease>();
  private readonly information = new Map<string, Dhcpv6InformationState>();
  private readonly informationTimers = new Map<string, TimerHandle>();
  private readonly maintained = new Map<string, Dhcpv6LeaseRequest>();
  private readonly leaseTimers = new Map<string, TimerHandle>();
  private readonly tallies = new Map<string, Tally>();
  private readonly reconfigureCounters = { accepted: 0, discarded: 0 };
  private transactionId = 1;
  private busy = false;

  constructor(private readonly host: Dhcpv6ClientHost, private readonly profile: Dhcpv6ClientProfile = HOST_PROFILE) {}

  getReconfigureCounters(): Readonly<{ accepted: number; discarded: number }> { return { ...this.reconfigureCounters }; }

  getInformation(iface: string): Readonly<Dhcpv6InformationState> | null { return this.information.get(iface) ?? null; }

  getLease(iface: string): Readonly<Dhcpv6ClientLease> | null { return this.leases.get(iface) ?? null; }

  statistics(iface: string): Dhcpv6ClientStatistics { return this.tallies.get(iface) ?? emptyTally(); }

  clearStatistics(iface?: string): void {
    if (iface === undefined) this.tallies.clear();
    else this.tallies.delete(iface);
  }

  clientDuid(iface: string): string { return this.host.duid?.() ?? `00:03:00:01:${this.host.port(iface)!.getMAC().toString()}`; }

  receive(iface: string, message: DHCPv6Packet, source: string, destination: IPAddress | IPv6Address): void {
    bump(this.tallyOf(iface).received, message.msgType);
    if (message.msgType === 'RECONFIGURE') { this.reconfigure(iface, message, destination); return; }
    if (message.clientDuid?.toLowerCase() !== this.clientDuid(iface).toLowerCase()) { this.tallyOf(iface).invalid++; return; }
    const box = this.inbox.get(iface) ?? [];
    box.push({ message, source });
    this.inbox.set(iface, box);
  }

  awaits(iface: string, transactionId: number): boolean { return this.pending.get(iface) === transactionId; }

  private tallyOf(iface: string): Tally {
    const known = this.tallies.get(iface) ?? emptyTally();
    this.tallies.set(iface, known);
    return known;
  }

  private reconfigure(iface: string, message: DHCPv6Packet, destination: IPAddress | IPv6Address): void {
    const discard = () => { this.reconfigureCounters.discarded++; };
    if (this.busy) return;
    const lease = this.leases.get(iface);
    const info = this.information.get(iface);
    const serverDuid = lease?.serverDuid ?? info?.serverDuid ?? null;
    const key = lease?.reconfigureKey ?? info?.reconfigureKey ?? null;
    if (!key || destination instanceof IPv6Address === false || (destination as IPv6Address).isMulticast()) return discard();
    if (message.serverDuid !== serverDuid || message.clientDuid !== this.clientDuid(iface)) return discard();
    if (!message.reconfigureMessage || !verifyReconfigure(message, key)) return discard();
    this.reconfigureCounters.accepted++;
    this.busy = true;
    try {
      if (message.reconfigureMessage === 'RENEW') this.renew(iface);
      else if (message.reconfigureMessage === 'REBIND') this.rebind(iface);
      else this.fetchInformation(iface);
    } finally {
      this.busy = false;
    }
  }

  private send(iface: string, message: DHCPv6Packet, unicastTo: string | null = null): readonly Received[] {
    this.host.listen();
    this.inbox.set(iface, []);
    this.pending.set(iface, message.transactionId);
    bump(this.tallyOf(iface).sent, message.msgType);
    this.host.transmit(iface, message, unicastTo);
    this.pending.delete(iface);
    return (this.inbox.get(iface) ?? []).filter((answer) => answer.message.transactionId === message.transactionId);
  }

  private exchange(iface: string, message: DHCPv6Packet, unicastTo: string | null = null): Received | null {
    return this.send(iface, message, unicastTo).find((answer) => answer.message.msgType === 'REPLY') ?? null;
  }

  private nextTransactionId(): number { return (this.transactionId = (this.transactionId + 1) & HIGHEST_TRANSACTION_ID); }

  fetchInformation(iface: string): readonly string[] | null {
    const port = this.host.port(iface);
    if (!port) return null;
    if (!port.isIPv6Enabled()) port.enableIPv6();
    const request = DHCPv6Packet.createInformationRequest(this.clientDuid(iface), this.nextTransactionId());
    request.optionRequest = [DHCPV6_OPTION.DNS_SERVERS, DHCPV6_OPTION.DOMAIN_LIST, DHCPV6_OPTION.INFORMATION_REFRESH_TIME];
    request.reconfigureAccept = true;
    const reply = this.exchange(iface, request)?.message;
    if (!reply) return null;

    const advertised = reply.informationRefreshTime ?? DHCPV6_IRT_DEFAULT;
    const refreshSeconds = advertised === DHCPV6_IRT_INFINITY ? advertised : Math.max(DHCPV6_IRT_MINIMUM, advertised);
    this.information.set(iface, { serverDuid: reply.serverDuid!, refreshSeconds, reconfigureKey: reconfigureKeyOf(reply) });
    this.scheduleInformationRefresh(iface, refreshSeconds);
    this.host.configured(iface, reply.dnsServers, reply.domainList[0] ?? null);
    return reply.dnsServers;
  }

  private scheduleInformationRefresh(iface: string, seconds: number): void {
    this.cancel(this.informationTimers, iface);
    if (seconds === DHCPV6_IRT_INFINITY) return;
    this.informationTimers.set(iface, this.host.scheduler().setTimeout(() => {
      this.informationTimers.delete(iface);
      this.fetchInformation(iface);
    }, seconds * 1000));
  }

  private cancel(timers: Map<string, TimerHandle>, iface: string): void {
    const running = timers.get(iface);
    if (running !== undefined) this.host.scheduler().clear(running);
    timers.delete(iface);
  }

  request(iface: string, verbose = false, wanted: Dhcpv6LeaseRequest = {}): string {
    const port = this.host.port(iface);
    if (!port) return verbose ? `${iface}: no such interface` : '';
    if (!port.isIPv6Enabled()) port.enableIPv6();

    const iaid = this.profile.iaid(iface);
    const clientDuid = this.clientDuid(iface);
    const solicit = DHCPv6Packet.createSolicit(clientDuid, iaid, this.nextTransactionId());
    if (wanted.addressless === true) solicit.ias = [];
    solicit.rapidCommit = wanted.rapidCommit === true;
    solicit.optionRequest = [DHCPV6_OPTION.DNS_SERVERS, DHCPV6_OPTION.DOMAIN_LIST, ...(this.profile.maintainsLease ? Object.values(DHCPV6_SERVICE_CODES) : [])];
    solicit.reconfigureAccept = true;
    if (wanted.prefixDelegation) solicit.prefixDelegations = [{ iaid, t1: 0, t2: 0, prefixes: (wanted.hints ?? []).map(unleased) }];
    const lines = ['DHCPv6 SOLICIT'];
    const answers = this.send(iface, solicit);
    let answer = answers.find(({ message }) => message.msgType === 'REPLY' && message.rapidCommit) ?? null;
    let preference = answer?.message.preference ?? 0;
    if (!answer) {
      const advertised = bestAdvertise(answers);
      if (!advertised) return verbose ? [...lines, 'No DHCPv6 ADVERTISE received'].join('\n') : '';
      const { message: advertise } = advertised;
      preference = advertise.preference ?? 0;
      lines.push(`DHCPv6 ADVERTISE of ${advertise.ia?.addresses[0]?.address ?? advertise.prefixDelegations[0].prefixes[0].prefix}`);

      const request = DHCPv6Packet.createClientMessage(
        'REQUEST', clientDuid, advertise.serverDuid, solicit.transactionId, advertise.ias.map(ia => ({ ...ia })),
        advertise.prefixDelegations.map(pd => ({ ...pd })));
      request.optionRequest = solicit.optionRequest;
      request.reconfigureAccept = true;
      lines.push('DHCPv6 REQUEST');
      answer = this.exchange(iface, request, advertise.serverUnicast);
    }

    const reply = answer?.message;
    const granted = reply?.ia?.addresses[0];
    const delegated = reply?.prefixDelegations[0]?.prefixes[0];
    if (!answer || !reply || (!granted && !delegated)) return verbose ? [...lines, 'No DHCPv6 REPLY received'].join('\n') : '';
    this.leases.set(iface, {
      serverDuid: reply.serverDuid!, iaid,
      address: granted?.address ?? null,
      prefix: delegated ? { prefix: delegated.prefix, prefixLength: delegated.prefixLength } : null,
      t1: reply.ia?.t1 ?? reply.prefixDelegations[0]?.t1 ?? 0,
      t2: reply.ia?.t2 ?? reply.prefixDelegations[0]?.t2 ?? 0,
      preferredLifetime: granted?.preferredLifetime ?? delegated?.preferredLifetime ?? 0,
      validLifetime: granted?.validLifetime ?? delegated?.validLifetime ?? 0,
      serverUnicast: reply.serverUnicast, reconfigureKey: reconfigureKeyOf(reply),
      serverAddress: answer.source, preference, obtainedAt: this.host.scheduler().now(), configuration: configurationOf(reply),
    });
    if (granted) {
      port.addDHCPv6Address(new IPv6Address(granted.address), this.profile.assignedPrefixLength);
      lines.push(`DHCPv6 REPLY of ${granted.address}${reply.rapidCommit ? ' (rapid commit)' : ''}`);
    }
    if (delegated) lines.push(`DHCPv6 REPLY prefix ${delegated.prefix}/${delegated.prefixLength}`);
    this.host.configured(iface, reply.dnsServers, reply.domainList[0] ?? null);
    this.host.leaseChanged?.(iface);
    return verbose ? lines.join('\n') : '';
  }

  maintain(iface: string, wanted: Dhcpv6LeaseRequest): void {
    this.maintained.set(iface, wanted);
    const held = this.leases.get(iface);
    if (held?.address) this.host.port(iface)?.addDHCPv6Address(new IPv6Address(held.address), this.profile.assignedPrefixLength);
    this.acquire(iface, FIRST_SOLICIT_RETRY_SECONDS);
  }

  abandon(iface: string): void {
    this.maintained.delete(iface);
    this.cancel(this.leaseTimers, iface);
    this.release(iface);
  }

  isMaintained(iface: string): boolean { return this.maintained.has(iface); }

  private acquire(iface: string, retrySeconds: number): void {
    const wanted = this.maintained.get(iface);
    if (wanted === undefined || this.leases.has(iface)) return;
    this.cancel(this.leaseTimers, iface);
    this.request(iface, false, wanted);
    if (this.leases.has(iface)) { this.keepAlive(iface); return; }
    this.after(iface, retrySeconds, () => {
      this.tallyOf(iface).retransmitted++;
      this.acquire(iface, Math.min(retrySeconds * 2, LONGEST_SOLICIT_RETRY_SECONDS));
    });
  }

  private after(iface: string, seconds: number, act: () => void): void {
    this.cancel(this.leaseTimers, iface);
    this.leaseTimers.set(iface, this.host.scheduler().setTimeout(() => { this.leaseTimers.delete(iface); act(); }, seconds * 1000));
  }

  private remaining({ obtainedAt }: Dhcpv6ClientLease, seconds: number): number {
    return Math.max(SHORTEST_TIMER_SECONDS, seconds - (this.host.scheduler().now() - obtainedAt) / 1000);
  }

  private keepAlive(iface: string): void {
    const lease = this.leases.get(iface);
    if (lease === undefined || !this.maintained.has(iface) || lease.t1 === DHCPV6_LIFETIME_INFINITY) return;
    this.after(iface, this.remaining(lease, lease.t1), () => {
      if (this.renew(iface) !== 'no-reply') { this.settle(iface); return; }
      this.after(iface, this.remaining(lease, lease.t2), () => {
        if (this.rebind(iface) !== 'no-reply') { this.settle(iface); return; }
        this.after(iface, this.remaining(lease, lease.validLifetime), () => { this.lose(iface, lease); this.settle(iface); });
      });
    });
  }

  private settle(iface: string): void {
    if (this.leases.has(iface)) this.keepAlive(iface);
    else this.acquire(iface, FIRST_SOLICIT_RETRY_SECONDS);
  }

  renewsIn(iface: string): number | null {
    const lease = this.leases.get(iface);
    return lease === undefined || lease.t1 === DHCPV6_LIFETIME_INFINITY ? null : Math.max(0, Math.round(this.remaining(lease, lease.t1)));
  }

  expiresIn(iface: string): number | null {
    const lease = this.leases.get(iface);
    return lease === undefined || lease.validLifetime === DHCPV6_LIFETIME_INFINITY ? null : Math.max(0, Math.round(this.remaining(lease, lease.validLifetime)));
  }

  private leaseMessage(
    msgType: 'CONFIRM' | 'RENEW' | 'REBIND' | 'RELEASE' | 'DECLINE' | 'REQUEST', iface: string,
  ): { packet: DHCPv6Packet; lease: Dhcpv6ClientLease } | null {
    const lease = this.leases.get(iface);
    if (!lease) return null;
    const withServer = msgType !== 'CONFIRM' && msgType !== 'REBIND';
    const ias = lease.address === null ? [] : [{
      iaid: lease.iaid, t1: 0, t2: 0, addresses: [{ address: lease.address, preferredLifetime: 0, validLifetime: 0 }],
    }];
    const pds = lease.prefix === null ? [] : [{ iaid: lease.iaid, t1: 0, t2: 0, prefixes: [unleased(lease.prefix)] }];
    const packet = DHCPv6Packet.createClientMessage(
      msgType, this.clientDuid(iface), withServer ? lease.serverDuid : null, this.nextTransactionId(), ias, pds);
    return { packet, lease };
  }

  private lose(iface: string, lease: Dhcpv6ClientLease): 'lost' {
    if (lease.address !== null) this.host.port(iface)?.removeIPv6Address(new IPv6Address(lease.address));
    this.leases.delete(iface);
    this.host.leaseChanged?.(iface);
    return 'lost';
  }

  private extendWith(iface: string, lease: Dhcpv6ClientLease, answer: Received): LeaseOutcome {
    const reply = answer.message;
    const ia = reply.ias.find(candidate => candidate.iaid === lease.iaid);
    const pd = reply.prefixDelegations.find(candidate => candidate.iaid === lease.iaid);
    const address = ia?.addresses.find(candidate => candidate.address === lease.address);
    const prefix = pd?.prefixes.find(candidate => candidate.prefix === lease.prefix?.prefix);
    const addressGone = lease.address !== null && (!address || address.validLifetime === 0);
    const prefixGone = lease.prefix !== null && (!prefix || prefix.validLifetime === 0);
    if (addressGone && prefixGone || (addressGone && lease.prefix === null) || (prefixGone && lease.address === null)) return this.lose(iface, lease);
    const source = address ?? prefix;
    if (!source) return 'unchanged';
    const { t1, t2 } = (address ? ia : pd)!;
    Object.assign(lease, {
      preferredLifetime: source.preferredLifetime, validLifetime: source.validLifetime, t1, t2, serverAddress: answer.source,
      obtainedAt: this.host.scheduler().now(), configuration: reply.dnsServers.length > 0 || reply.domainList.length > 0 ? configurationOf(reply) : lease.configuration,
    });
    this.host.leaseChanged?.(iface);
    return 'extended';
  }

  renew(iface: string): LeaseOutcome | 'no-reply' | 'no-lease' {
    const built = this.leaseMessage('RENEW', iface);
    if (!built) return 'no-lease';
    const reply = this.exchange(iface, built.packet, built.lease.serverUnicast);
    return reply ? this.settleReply(iface, built.lease, reply) : 'no-reply';
  }

  rebind(iface: string): LeaseOutcome | 'no-reply' | 'no-lease' {
    const built = this.leaseMessage('REBIND', iface);
    if (!built) return 'no-lease';
    const reply = this.exchange(iface, built.packet);
    return reply ? this.settleReply(iface, built.lease, reply) : 'no-reply';
  }

  private settleReply(iface: string, lease: Dhcpv6ClientLease, answer: Received): LeaseOutcome {
    const { ias, prefixDelegations } = answer.message;
    const noBinding = [...ias, ...prefixDelegations].some(({ statusCode }) => statusCode === DHCPV6_STATUS.NoBinding);
    if (!noBinding) return this.extendWith(iface, lease, answer);
    const granted = this.exchange(iface, this.leaseMessage('REQUEST', iface)!.packet, lease.serverUnicast)?.message;
    const address = granted?.ias.find(ia => ia.iaid === lease.iaid)?.addresses[0];
    const prefix = granted?.prefixDelegations.find(pd => pd.iaid === lease.iaid)?.prefixes[0];
    if (!address && !prefix) return this.lose(iface, lease);
    const port = this.host.port(iface);
    if (lease.address && address && address.address !== lease.address && port) {
      port.removeIPv6Address(new IPv6Address(lease.address));
      port.addDHCPv6Address(new IPv6Address(address.address), this.profile.assignedPrefixLength);
      lease.address = address.address;
    }
    if (prefix) lease.prefix = { prefix: prefix.prefix, prefixLength: prefix.prefixLength };
    const source = address ?? prefix!;
    Object.assign(lease, { preferredLifetime: source.preferredLifetime, validLifetime: source.validLifetime, obtainedAt: this.host.scheduler().now() });
    this.host.leaseChanged?.(iface);
    return 'extended';
  }

  confirm(iface: string): 'success' | 'not-on-link' | 'no-reply' | 'no-lease' {
    const built = this.leaseMessage('CONFIRM', iface);
    if (!built) return 'no-lease';
    const reply = this.exchange(iface, built.packet)?.message;
    if (!reply) return 'no-reply';
    if (reply.statusCode !== DHCPV6_STATUS.NotOnLink) return 'success';
    this.lose(iface, built.lease);
    return 'not-on-link';
  }

  release(iface: string): boolean { return this.relinquish('RELEASE', iface); }

  decline(iface: string): boolean { return this.relinquish('DECLINE', iface); }

  private relinquish(msgType: 'RELEASE' | 'DECLINE', iface: string): boolean {
    const built = this.leaseMessage(msgType, iface);
    if (!built) return false;
    const reply = this.exchange(iface, built.packet, built.lease.serverUnicast)?.message;
    this.lose(iface, built.lease);
    return reply !== undefined && (reply.statusCode ?? DHCPV6_STATUS.Success) === DHCPV6_STATUS.Success;
  }
}

function reconfigureKeyOf(reply: DHCPv6Packet): string | null {
  return reply.reconfigureAccept && reply.authentication?.type === 1 ? reply.authentication.value : null;
}

function configurationOf({ dnsServers, domainList, services, informationRefreshTime }: DHCPv6Packet): Dhcpv6ReceivedConfiguration {
  return { dnsServers: [...dnsServers], domainList: [...domainList], services: { ...services }, informationRefreshTime: informationRefreshTime ?? 0 };
}

function bestAdvertise(answers: readonly Received[]): Received | undefined {
  return answers.filter(({ message }) => message.msgType === 'ADVERTISE' && (message.ia?.addresses[0] || message.prefixDelegations[0]?.prefixes[0]))
    .reduce<Received | undefined>((best, next) => ((next.message.preference ?? 0) > (best?.message.preference ?? -1) ? next : best), undefined);
}
