import type { AsaAaaMethod, AsaAccountServiceType, AsaConsole } from '../AsaRunningState';
import type { AsaFirewall } from '../AsaFirewall';
import type { AaaGroup } from './AaaGroups';
import type { AccountedSession, AdministrativeAttributes } from './AsaAaaServers';

const ADMINISTRATIVE = 6;
const SHELL_ONLY = [1, 2, 7];
const HIGHEST = 15;
const HIDDEN = '*****';
const LOCAL_SERVICE_TYPES: Readonly<Record<AsaAccountServiceType, number>> = { admin: ADMINISTRATIVE, 'nas-prompt': 7, 'remote-access': 5 };

export interface Admission {
  readonly user: string;
  readonly enters: boolean;
  readonly enables: boolean;
  readonly privilege: number | undefined;
}

export type AccountedConsole = Extract<AsaConsole, 'serial' | 'telnet' | 'ssh' | 'enable'>;

interface Proof { readonly attributes: AdministrativeAttributes; readonly group?: AaaGroup }

const originOf = (console: AsaConsole, from: string): string => (console === 'serial' ? 'console' : from);

export class AdministratorAccess {
  private readonly admissions = new Map<string, Admission>();

  constructor(private readonly fw: AsaFirewall) {}

  private get state() { return this.fw.runningState(); }

  admissionOf(user: string): Admission | undefined { return this.admissions.get(user); }

  forget(user: string): void { this.admissions.delete(user); }

  private group(tag: string | undefined): AaaGroup | undefined { return tag === undefined ? undefined : this.fw.aaaServers().groups.get(tag); }

  shown(user: string): string {
    return this.state.accounts.has(user) || !this.fw.getLoggingConfig().settings.hidesUsernames ? user : HIDDEN;
  }

  private logTransaction(accepted: boolean, user: string): void { if (accepted) this.fw.logNumbered('113008', `AAA transaction status ACCEPT: user = ${user}`); }

  private async proveRemotely(group: AaaGroup, console: AsaConsole, user: string, password: string, from: string): Promise<Proof | null | undefined> {
    const verdict = await this.fw.aaaServers().authenticate(group, user, password, console === 'enable' ? 'enable' : 'login');
    if (verdict === undefined) return undefined;
    if (!verdict.accepted) {
      this.fw.logNumbered('113005', `AAA user authentication Rejected: reason = AAA failure: server = ${verdict.address}, User = ${this.shown(user)}: user IP = ${from}`);
      return null;
    }
    this.fw.logNumbered('113004', `AAA user authentication Successful: server = ${verdict.address}, User = ${user}`);
    this.logTransaction(true, user);
    return { attributes: verdict.attributes, group };
  }

  private proveLocally(user: string, password: string, from: string): Proof | null {
    if (!this.fw.authenticateAdmin(user, password)) {
      this.fw.logNumbered('113015', `AAA user authentication Rejected: reason = Invalid password: local database: user = ${this.shown(user)}: user IP = ${from}`);
      return null;
    }
    this.fw.logNumbered('113012', `AAA user authentication Successful: local database: user = ${user}`);
    this.logTransaction(true, user);
    return { attributes: this.localAttributes(user) };
  }

  async provesUser({ group: tag, local }: AsaAaaMethod, user: string, password: string, from: string): Promise<boolean> {
    const group = this.group(tag);
    const remote = group === undefined ? undefined : await this.proveRemotely(group, 'ssh', user, password, from);
    if (remote !== undefined) return remote !== null;
    return (tag === undefined || local) && this.state.accounts.has(user) && this.proveLocally(user, password, from) !== null;
  }

  private isShutOut(console: AsaConsole, user: string): boolean {
    return console !== 'serial' && console !== 'enable' && this.state.passwordPolicy.expired(this.state.accounts.get(user), this.fw.localClockMs());
  }

  private localAttributes(user: string): AdministrativeAttributes {
    const account = this.state.accounts.get(user);
    return account === undefined ? {} : { serviceType: LOCAL_SERVICE_TYPES[account.serviceType ?? 'admin'], privilege: account.privilege };
  }

  async authenticate(console: AsaConsole, user: string, password: string, from: string): Promise<Admission | null> {
    const method = this.state.authentication.get(console);
    const group = this.group(method?.group);
    let proof = group === undefined ? undefined : await this.proveRemotely(group, console, user, password, from);
    if (proof === undefined && (method === undefined || method.local)) proof = this.proveLocally(user, password, from);
    if (!proof || (proof.group === undefined && this.isShutOut(console, user))) {
      if (console !== 'enable') this.fw.loginHistory().record(user, originOf(console, from), false);
      return null;
    }
    const admission = await this.authorize(console, user, proof);
    if (console !== 'enable' && admission.enters) this.admissions.set(user, admission);
    if (console !== 'enable') this.fw.loginHistory().record(user, originOf(console, from), admission.enters, admission.privilege);
    return admission;
  }

  async verifiesTraffic(tag: string | undefined, user: string, password: string, from: string): Promise<boolean> {
    const group = this.group(tag);
    if (tag !== undefined && group === undefined) return false;
    return Boolean(group === undefined ? this.proveLocally(user, password, from) : await this.proveRemotely(group, 'ssh', user, password, from));
  }

  private async authorize(console: AsaConsole, user: string, { attributes, group }: Proof): Promise<Admission> {
    const authorization = this.state.execAuthorization;
    if (authorization === null || console === 'serial') return { user, enters: true, enables: true, privilege: attributes.privilege };
    if (authorization.source === 'LOCAL') return this.byServiceType(user, this.localAttributes(user));
    if (group?.protocol !== 'tacacs+') return this.byServiceType(user, attributes);
    const answer = await this.fw.aaaServers().authorizeShell(group, user);
    return { user, enters: answer?.authorized === true, enables: answer?.authorized === true && (answer.privilege ?? 1) <= 1, privilege: answer?.privilege };
  }

  private byServiceType(user: string, { serviceType, privilege }: AdministrativeAttributes): Admission {
    const enables = serviceType === ADMINISTRATIVE;
    return { user, enters: enables || SHELL_ONLY.includes(serviceType ?? 0), enables, privilege };
  }

  enableLevel({ privilege }: Admission): number { return privilege ?? HIGHEST; }

  async commandAllowed(user: string, line: string, locally: () => boolean): Promise<boolean> {
    const method = this.state.commandAuthorization;
    const group = this.group(method?.group);
    if (group === undefined) return locally();
    const answer = await this.fw.aaaServers().authorizeCommand(group, user, line);
    return answer ?? (method?.local === true && locally());
  }

  opened(console: AccountedConsole, user: string, remoteAddress: string): AccountedSession | undefined {
    const group = this.group(this.state.accounting.get(console));
    if (group === undefined) return undefined;
    const session = this.fw.aaaServers().opens(user, console, remoteAddress);
    void this.fw.aaaServers().accountSession(group, session, 'start');
    return session;
  }

  closed(console: AccountedConsole, session: AccountedSession | undefined): void {
    const group = this.group(this.state.accounting.get(console));
    if (group !== undefined && session !== undefined) void this.fw.aaaServers().accountSession(group, session, 'stop');
  }

  commandTyped(user: string, line: string, level: number): void {
    const { commandAccounting } = this.state;
    const group = this.group(commandAccounting?.group);
    if (group !== undefined && level >= (commandAccounting?.privilege ?? 0)) void this.fw.aaaServers().accountCommand(group, user, line);
  }

  usesGroup(tag: string): boolean {
    const { authentication, commandAuthorization, accounting, commandAccounting } = this.state;
    return [...authentication.values()].some((method) => method.group === tag) || commandAuthorization?.group === tag
      || this.fw.trafficAccess().usesGroup(tag) || [...accounting.values()].includes(tag) || commandAccounting?.group === tag || this.vpnMethods().some(({ group }) => group === tag);
  }

  private vpnMethods(): readonly AsaAaaMethod[] { return this.fw.siteToSite().configuration.authenticationMethods(); }

  fallsBackToLocal(tag: string): boolean {
    const { authentication, commandAuthorization } = this.state;
    return [...authentication.values(), ...(commandAuthorization === null ? [] : [commandAuthorization]), ...this.vpnMethods()].some((method) => method.group === tag && method.local);
  }
}
