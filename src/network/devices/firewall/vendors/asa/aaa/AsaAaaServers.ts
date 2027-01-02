import { acctAttributesFor, generateAcctSessionId } from '../../../../../radius/accounting';
import type { RadiusAccountingClient } from '../../../../../radius/RadiusAccountingClient';
import type { RadiusClientAgent } from '../../../../../radius/RadiusClientAgent';
import { parseAuthorization } from '../../../../../radius/authorization';
import type { TacacsClientAgent } from '../../../../../tacacs/TacacsClientAgent';
import { shellAccountingArguments } from '../../../../../tacacs/shellAccounting';
import type { LdapAuthenticationResult, LdapServerProfile } from '../../../identity/LdapAuthentication';
import { NAS_PORT_TYPE_VIRTUAL } from '../../../../../radius/eap';
import type { EapRound } from '../../../../router/aaa/RadiusEapRelay';
import { AaaGroup, type AaaServer, emptyStatistics, type LdapAttributeMap } from './AaaGroups';
import { AaaTransactions, type Attempt } from './AaaTransactions';

const ACCOUNTING_SOURCE_PORT = 49998;
const LDAP_PRIVILEGE = 'cvpn3000-privilege-level';
const ADMINISTRATIVE_SERVICE = 6;

export interface AdministrativeAttributes {
  readonly serviceType?: number;
  readonly privilege?: number;
  readonly authorized?: boolean;
  readonly mapped?: ReadonlyMap<string, string>;
}

export type AaaVerdict =
  | { readonly accepted: true; readonly address: string; readonly attributes: AdministrativeAttributes }
  | { readonly accepted: false; readonly address: string };

export interface AccountedSession {
  readonly user: string;
  readonly startedMs: number;
  readonly line: string;
  readonly remoteAddress: string;
  readonly sessionId: string;
  readonly task: number;
  readonly octets?: () => { readonly input: number; readonly output: number };
}

export interface AsaAaaServersPorts {
  now(): number;
  radius(): RadiusClientAgent;
  accounting(): RadiusAccountingClient;
  tacacs(): TacacsClientAgent;
  ldap(address: string, host: string, profile: LdapServerProfile, user: string, password: string): LdapAuthenticationResult;
  addressOf(host: string): Promise<string | null>;
  reaches(address: string, nameif: string): boolean;
  sourceToward(address: string): string;
  fallsBackToLocal(group: AaaGroup): boolean;
  marked(group: AaaGroup, address: string, state: 'FAILED' | 'ACTIVE'): void;
}

type Delivery<T> = (server: AaaServer, address: string) => Promise<T | undefined>;

export class AsaAaaServers {
  readonly groups = new Map<string, AaaGroup>();
  readonly attributeMaps = new Map<string, LdapAttributeMap>();
  private readonly refusals = new Set<string>();
  private readonly transactions: AaaTransactions;
  private nextTask = 1;

  constructor(private readonly ports: AsaAaaServersPorts) {
    this.transactions = new AaaTransactions({
      now: () => ports.now(), fallsBackToLocal: (group) => ports.fallsBackToLocal(group),
      marked: (group, server, state) => { ports.marked(group, server.host, state); },
    });
  }

  refresh(): void {
    for (const group of this.groups.values()) if (group.reactivation.mode === 'timed' || this.ports.fallsBackToLocal(group)) this.transactions.reactivateDue(group);
  }

  portUnreachable(address: string): void {
    this.refusals.add(address);
    this.ports.radius().giveUpOn(address);
    this.ports.accounting().giveUpOn(address);
  }

  private async reach<T>(server: AaaServer, deliver: Delivery<T>): Promise<Attempt<T>> {
    const address = await this.ports.addressOf(server.host);
    if (address === null || !this.ports.reaches(address, server.nameif)) return { failure: 'silent' };
    this.refusals.delete(address);
    const answer = await deliver(server, address);
    if (answer !== undefined) return { answer };
    return { failure: this.refusals.delete(address) ? 'refused' : 'silent' };
  }

  private transact<T>(group: AaaGroup, deliver: Delivery<T>): Promise<T | undefined> {
    return this.transactions.run(group, (server) => this.reach(server, deliver));
  }

  authenticate(group: AaaGroup, user: string, password: string, purpose: 'login' | 'enable'): Promise<AaaVerdict | undefined> {
    return this.transact(group, (server, address) => this.verify(group, server, address, user, password, purpose));
  }

  async test(group: AaaGroup, server: AaaServer, user: string, password: string): Promise<AaaVerdict | undefined> {
    const outcome = await this.transactions.once(server, (each) => this.reach(each, (target, address) => this.verify(group, target, address, user, password, 'login')));
    return 'answer' in outcome ? outcome.answer : undefined;
  }

  private async verify(
    group: AaaGroup, server: AaaServer, address: string, user: string, password: string, purpose: 'login' | 'enable',
  ): Promise<AaaVerdict | undefined> {
    server.statistics.authentications++;
    const verdict = group.protocol === 'radius'
      ? await this.askRadius(server, address, user, password)
      : group.protocol === 'ldap' ? this.askLdap(server, address, user, password, purpose) : await this.askTacacs(server, address, user, password, purpose);
    if (verdict?.accepted === true) server.statistics.accepts++;
    if (verdict?.accepted === false) server.statistics.rejects++;
    return verdict;
  }

  eapConversation(group: AaaGroup): EapRound {
    let bound: string | undefined;
    return async (username, eapHex, state) => await this.transact(group, async (server, address) => {
      if (bound !== undefined && bound !== address) return undefined;
      const radius = this.ports.radius();
      radius.addServer(address, server.key ?? '', { port: server.authenticationPort, requiresMessageAuthenticator: server.requiresMessageAuthenticator, ...this.waits(server) });
      if (state === null) server.statistics.authentications++;
      const outcome = await radius.sendEapRound(username, eapHex, state, { portType: NAS_PORT_TYPE_VIRTUAL }, address);
      if (outcome.kind === 'timeout') return undefined;
      bound = address;
      server.statistics[outcome.kind === 'accept' ? 'accepts' : outcome.kind === 'reject' ? 'rejects' : 'challenges']++;
      return outcome;
    }) ?? { kind: 'timeout' };
  }

  private waits(server: AaaServer): { timeoutMs: number; retransmit: number; lastWaitMs: number } {
    const tries = Math.max(1, Math.ceil(server.timeoutSec / server.retrySec));
    return { timeoutMs: server.retrySec * 1000, retransmit: tries - 1, lastWaitMs: (server.timeoutSec - (tries - 1) * server.retrySec) * 1000 };
  }

  private async askRadius(server: AaaServer, address: string, user: string, password: string): Promise<AaaVerdict | undefined> {
    const radius = this.ports.radius();
    radius.addServer(address, server.key ?? '', { port: server.authenticationPort, requiresMessageAuthenticator: server.requiresMessageAuthenticator, ...this.waits(server) });
    const before = { ...radius.counters.phase(address, 'authentication') };
    const { result, attributes } = await radius.authenticateWithAttributes(user, password, 'pap', address);
    const after = radius.counters.phase(address, 'authentication');
    server.statistics.retransmissions += after.retransmissions - before.retransmissions;
    server.statistics.challenges += after.challenges - before.challenges;
    server.statistics.badAuthenticators += after.incorrect - before.incorrect;
    if (result === 'timeout') return undefined;
    this.measured(server, after.lastResponseMs);
    if (result === 'reject') return { accepted: false, address };
    const { privilegeLevel, serviceType } = parseAuthorization([...attributes]);
    return { accepted: true, address, attributes: { serviceType, privilege: privilegeLevel } };
  }

  private async askTacacs(server: AaaServer, address: string, user: string, password: string, purpose: 'login' | 'enable'): Promise<AaaVerdict | undefined> {
    const { status } = await this.tacacsToward(server, address).authenticate(user, password, address, { service: purpose, privLvl: purpose === 'enable' ? 15 : 1 });
    if (status === 'timeout' || status === 'error') return undefined;
    this.measured(server, 0);
    return status === 'pass' ? { accepted: true, address, attributes: {} } : { accepted: false, address };
  }

  private askLdap(server: AaaServer, address: string, user: string, password: string, purpose: 'login' | 'enable'): AaaVerdict | undefined {
    const { ldap } = server;
    if (ldap.namingAttribute === undefined || purpose === 'enable') return { accepted: false, address };
    const map = this.attributeMaps.get(ldap.attributeMap ?? '');
    const { kind, attributes } = this.ports.ldap(address, server.host, {
      port: server.portFor('ldap'), baseDn: ldap.baseDn, cnid: ldap.namingAttribute, bindType: ldap.loginDn === undefined ? 'anonymous' : 'regular', username: ldap.loginDn ?? '', password: ldap.loginPassword ?? '',
      security: ldap.overSsl ? 'ldaps' : 'disable', identityCheck: false, memberAttribute: 'memberOf', groupMemberCheck: 'user-attr', groupSearchBase: ldap.groupBaseDn ?? '', groupObjectFilter: '', recursive: false,
      oneLevel: !ldap.subtree, alsoRead: [...map?.names.keys() ?? []],
    }, user, password);
    if (kind === 'unreachable') return undefined;
    this.measured(server, 0);
    if (kind === 'reject') return { accepted: false, address };
    const mapped = map?.translate(attributes ?? new Map()) ?? new Map<string, string>();
    const privilege = Number(mapped.get(LDAP_PRIVILEGE));
    return { accepted: true, address, attributes: { mapped, ...(Number.isInteger(privilege) && privilege >= 0 && privilege <= 15 && mapped.has(LDAP_PRIVILEGE) ? { privilege, serviceType: ADMINISTRATIVE_SERVICE } : {}) } };
  }

  private tacacsToward(server: AaaServer, address: string): TacacsClientAgent {
    const tacacs = this.ports.tacacs();
    tacacs.addServer(address, server.key ?? '', { port: server.portFor('tacacs+'), timeoutMs: server.timeoutSec * 1000 });
    return tacacs;
  }

  private measured(server: AaaServer, milliseconds: number): void {
    server.statistics.roundTrips++;
    server.statistics.roundTripMs += milliseconds;
  }

  authorizeShell(group: AaaGroup, user: string): Promise<AdministrativeAttributes | undefined> {
    return this.transact(group, async (server, address) => {
      server.statistics.authorizations++;
      const { status, privLvl } = await this.tacacsToward(server, address).authorizeShell(user, address);
      if (status === 'timeout' || status === 'error') return undefined;
      return { authorized: status === 'pass-add' || status === 'pass-repl', privilege: privLvl ?? undefined };
    });
  }

  authorizeCommand(group: AaaGroup, user: string, line: string): Promise<boolean | undefined> {
    return this.transact(group, async (server, address) => {
      server.statistics.authorizations++;
      const status = await this.tacacsToward(server, address).authorize(user, line, address);
      if (status === 'timeout' || status === 'error') return undefined;
      return status === 'pass-add' || status === 'pass-repl';
    });
  }

  opens(user: string, line: string, remoteAddress: string): AccountedSession {
    return { user, line, remoteAddress, startedMs: this.ports.now(), sessionId: generateAcctSessionId(), task: this.nextTask++ };
  }

  accountSession(group: AaaGroup, session: AccountedSession, moment: 'start' | 'stop'): Promise<unknown> {
    return this.account(group, async (server, address) => {
      if (group.protocol === 'radius') return this.accountOverRadius(server, address, session, moment);
      const status = await this.tacacsToward(server, address).account(
        session.user, [moment], shellAccountingArguments(session.task, session.startedMs, this.ports.now(), moment),
        { port: session.line, remoteAddress: session.remoteAddress }, address);
      return status === 'success' ? true : undefined;
    });
  }

  accountCommand(group: AaaGroup, user: string, line: string): Promise<unknown> {
    return this.account(group, async (server, address) => (
      await this.tacacsToward(server, address).accountCommand(user, line, ['stop'], address) === 'success' ? true : undefined));
  }

  private account(group: AaaGroup, deliver: Delivery<unknown>): Promise<unknown> {
    const counted: Delivery<unknown> = (server, address) => {
      server.statistics.accountings++;
      return deliver(server, address);
    };
    return group.simultaneousAccounting ? this.transactions.everyServer(group, (server) => this.reach(server, counted)) : this.transact(group, counted);
  }

  private async accountOverRadius(server: AaaServer, address: string, session: AccountedSession, moment: 'start' | 'stop'): Promise<true | undefined> {
    const client = this.ports.accounting();
    client.addServer(address, server.key ?? '', { port: server.accountingPort });
    const { reply, transmissions } = await client.sendAttributes(address, acctAttributesFor({
      sessionId: session.sessionId, username: session.user, nasIp: this.ports.sourceToward(address), status: moment, delaySec: 0,
      sessionTimeSec: Math.floor((this.ports.now() - session.startedMs) / 1000), inputOctets: session.octets?.().input ?? 0, outputOctets: session.octets?.().output ?? 0,
      ...(moment === 'stop' ? { terminateCause: 'user-request' as const } : {}),
    }), { sourcePort: ACCOUNTING_SOURCE_PORT, port: server.accountingPort, ...this.waits(server) });
    server.statistics.retransmissions += Math.max(0, transmissions - 1);
    return reply === null ? undefined : true;
  }

  clearStatistics(servers: readonly AaaServer[]): void { for (const server of servers) server.statistics = emptyStatistics(); }
}
