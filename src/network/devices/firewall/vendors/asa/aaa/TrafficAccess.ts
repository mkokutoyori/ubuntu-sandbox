import { IP_PROTO_ICMP, IP_PROTO_TCP, IP_PROTO_UDP, type IPv4Packet } from '@/network/core/types';
import { classifyIpv4Destination } from '@/network/layers/internet/InternetLayer';
import { buildBasicChallengeHeader, parseBasicCredentials } from '@/network/http/auth/BasicAuth';
import { createResponse, type HttpMessage } from '@/network/http/semantics/types';
import { capturableHttp } from '../../../auth/CaptivePortalRedirect';
import { transportPorts } from '../../../policy/probeFields';
import type { FirewallSession } from '../../../session/SessionTable';
import type { TreatedFlow } from '../../../session/FlowTreatment';
import type { AsaFirewall } from '../AsaFirewall';
import type { AccountedSession } from './AsaAaaServers';

export const LOCAL_DATABASE = 'LOCAL';
export const DEFAULT_HTTP_PROMPT = 'HTTP Authentication';
const CAPTURED_FOR_MS = 60_000;
const SERVICES: Readonly<Record<number, string>> = { 21: 'ftp', 23: 'telnet', 80: 'http', 443: 'https' };

export type TrafficService = 'authentication' | 'authorization' | 'accounting';
export interface TrafficRule { readonly service: TrafficService; readonly acl: string; readonly nameif: string; readonly tag: string }

type Decision = { readonly kind: 'answered'; readonly allowed: boolean } | { readonly kind: 'asked'; readonly waiting: IPv4Packet[] };

const flowId = ({ sourceIP, destIP, sourcePort, destPort }: Pick<TreatedFlow, 'sourceIP' | 'destIP' | 'sourcePort' | 'destPort'>): string => `${sourceIP}:${sourcePort}>${destIP}:${destPort}`;

export class TrafficAccess {
  readonly rules: TrafficRule[] = [];
  httpPrompt = DEFAULT_HTTP_PROMPT;
  inProgress = 0;
  mostUsers = 0;
  mostInProgress = 0;
  private readonly captured = new Map<string, number>();
  private readonly decisions = new Map<string, Decision>();
  private readonly accounted = new WeakMap<FirewallSession, { readonly rule: TrafficRule; readonly record: AccountedSession }>();

  constructor(private readonly fw: AsaFirewall) {}

  get users() { return this.fw.getIdentityTable(); }

  usesGroup(tag: string): boolean { return this.rules.some((rule) => rule.tag === tag); }

  accessListsUsed(): readonly string[] { return this.rules.map(({ acl }) => acl); }

  changed(): void {
    const portal = this.fw.getCaptivePortal();
    if (this.rules.some(({ service }) => service === 'authentication')) portal.arm();
    else portal.disarm();
    this.decisions.clear();
  }

  forget(user: string | undefined): boolean {
    this.decisions.clear();
    if (user === undefined) { this.users.clear(); return true; }
    return this.users.releaseUser(user) > 0;
  }

  private ruleFor(service: TrafficService, nameif: string | undefined, flow: TreatedFlow): TrafficRule | undefined {
    return this.rules.find((rule) => rule.service === service && rule.nameif === nameif && this.fw.accessPolicy().classifies(rule.acl, flow, false));
  }

  refuses(iface: string, packet: IPv4Packet): boolean {
    if (this.rules.length === 0) return false;
    const { sourcePort = 0, destPort = 0, icmpType, icmpCode } = transportPorts(packet);
    const flow: TreatedFlow = { ingressInterface: iface, egressInterface: '', protocol: packet.protocol, tos: packet.tos, sourceIP: packet.sourceIP.toString(), destIP: packet.destinationIP.toString(), sourcePort, destPort, icmpType, icmpCode };
    const id = flowId(flow);
    if (packet.protocol === IP_PROTO_TCP && (this.captured.get(id) ?? 0) > this.fw.now()) return this.intercept(iface, packet, id);
    const nameif = this.fw.getZoneTable().zoneOf(iface);
    const [authentication, authorization] = (['authentication', 'authorization'] as const).map((service) => this.ruleFor(service, nameif, flow));
    if (authentication === undefined && authorization === undefined) return false;
    if (!this.crosses(packet) || this.fw.getSessionTable().lookup(flow) !== undefined) return false;
    const identity = this.users.lookup(flow.sourceIP);
    if (identity === undefined) return authentication !== undefined && capturableHttp(packet) ? this.intercept(iface, packet, id) : true;
    return authorization !== undefined && !this.authorized(authorization, identity.user, flow, iface, packet);
  }

  private crosses({ destinationIP }: IPv4Packet): boolean {
    return classifyIpv4Destination(destinationIP) === 'unicast' && this.fw.getInterfaceTable().owningInterface(destinationIP.toString()) === undefined;
  }

  private intercept(iface: string, packet: IPv4Packet, id: string): true {
    const now = this.fw.now();
    for (const [each, untilMs] of this.captured) if (untilMs <= now) this.captured.delete(each);
    this.captured.set(id, now + CAPTURED_FOR_MS);
    this.fw.getTcpStack().handleIp(iface, packet.sourceIP, packet);
    return true;
  }

  private authorized(rule: TrafficRule, user: string, flow: TreatedFlow, iface: string, packet: IPv4Packet): boolean {
    const service = flow.protocol === IP_PROTO_TCP && SERVICES[flow.destPort] !== undefined ? SERVICES[flow.destPort] : flow.protocol === IP_PROTO_ICMP ? `${flow.protocol}/${flow.icmpType ?? 0}` : `${flow.protocol}/${flow.destPort}`;
    const key = `${user}|${flow.sourceIP}|${service}|${flow.destIP}`;
    const known = this.decisions.get(key);
    if (known?.kind === 'answered') return known.allowed;
    if (known !== undefined) { known.waiting.push(packet); return false; }
    const waiting = [packet];
    this.decisions.set(key, { kind: 'asked', waiting });
    const group = this.fw.aaaServers().groups.get(rule.tag);
    void (group === undefined ? Promise.resolve(false) : this.fw.aaaServers().authorizeCommand(group, user, `${service} ${flow.destIP}`)).then((answer) => {
      if (answer === undefined) this.decisions.delete(key);
      else this.decisions.set(key, { kind: 'answered', allowed: answer });
      if (answer === true) for (const held of waiting) this.fw.reinject(iface, held);
    });
    return false;
  }

  answers(client: { readonly ip: string; readonly port: number }, request: HttpMessage): Promise<HttpMessage> | null {
    return [...this.captured.keys()].some((id) => id.startsWith(`${client.ip}:${client.port}>`)) ? this.challenge(client.ip, request) : null;
  }

  private async challenge(address: string, request: HttpMessage): Promise<HttpMessage> {
    const credentials = parseBasicCredentials(request.headers.get('Authorization') ?? '');
    const rule = this.rules.find(({ service, nameif }) => service === 'authentication' && this.fw.portNamed(nameif) === this.fw.egressInterfaceOf(address));
    if (credentials === null || rule === undefined || !await this.proves(rule, credentials.username, credentials.password, address)) return this.closing(401, 'Unauthorized', ['WWW-Authenticate', buildBasicChallengeHeader({ scheme: 'Basic', realm: this.httpPrompt })]);
    return this.closing(302, 'Found', ['Location', `http://${request.headers.get('Host') ?? ''}${request.target ?? '/'}`]);
  }

  private closing(status: number, reason: string, [name, value]: readonly [string, string]): HttpMessage {
    const response = createResponse(status, reason);
    for (const [header, text] of [[name, value], ['Content-Length', '0'], ['Connection', 'close']]) response.headers.set(header, text);
    return response;
  }

  private async proves(rule: TrafficRule, user: string, password: string, address: string): Promise<boolean> {
    this.inProgress++;
    this.mostInProgress = Math.max(this.mostInProgress, this.inProgress);
    const proved = await this.fw.administrators().verifiesTraffic(rule.tag === LOCAL_DATABASE ? undefined : rule.tag, user, password, address);
    this.inProgress--;
    if (!proved) return false;
    const { timeouts } = this.fw.servicePolicies();
    const seconds = timeouts.get('uauth');
    this.users.setTimeoutPolicy(timeouts.uauthMode === 'absolute' ? 'hard-timeout' : 'idle-timeout', seconds);
    this.users.bind({ address, user, source: 'local', groups: [], timeoutSec: seconds });
    this.mostUsers = Math.max(this.mostUsers, this.users.size());
    return true;
  }

  opened(session: FirewallSession): void {
    const { c2s, ingressInterface } = session;
    if (c2s.protocol !== IP_PROTO_TCP && c2s.protocol !== IP_PROTO_UDP) return;
    const rule = this.ruleFor('accounting', this.fw.getZoneTable().zoneOf(ingressInterface), { ...c2s, ingressInterface, egressInterface: '', tos: 0 });
    const group = this.fw.aaaServers().groups.get(rule?.tag ?? '');
    if (rule === undefined || group === undefined) return;
    const user = this.users.lookup(c2s.sourceIP)?.user ?? c2s.sourceIP;
    const { counters } = session;
    const record = { ...this.fw.aaaServers().opens(user, `${c2s.protocol}/${c2s.destPort}`, c2s.sourceIP), octets: () => ({ input: counters.bytesC2S, output: counters.bytesS2C }) };
    this.accounted.set(session, { rule, record });
    void this.fw.aaaServers().accountSession(group, record, 'start');
  }

  closed(session: FirewallSession): void {
    const held = this.accounted.get(session);
    const group = this.fw.aaaServers().groups.get(held?.rule.tag ?? '');
    this.accounted.delete(session);
    if (held !== undefined && group !== undefined) void this.fw.aaaServers().accountSession(group, held.record, 'stop');
  }

  reset(): void { this.rules.length = 0; this.httpPrompt = DEFAULT_HTTP_PROMPT; this.changed(); }
}
