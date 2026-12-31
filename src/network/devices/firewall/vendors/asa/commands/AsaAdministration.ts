import type { CommandInteractionPlan } from '@/shell/interaction/CommandInteraction';
import type { AsaAdministrationHost } from '@/cli/vendors/asa/asaAdministrationFamily';
import { isValidIPv4, isValidSubnetMask } from '@/network/core/ip';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_ACCOUNT_SERVICE_TYPES, ASA_CONSOLES, type AsaAaaMethod, type AsaAccount, type AsaCommandForm, type AsaCommandPrivilege, type AsaConsole } from '../AsaRunningState';
import { ASA_INVALID_INPUT, ASA_INVALID_PASSWORD, ASA_LOCAL_DATABASE_EMPTIED, ASA_LOCAL_DATABASE_EMPTY, ASA_OWN_PASSWORD, ASA_PASSWORD_AGAINST_POLICY, ASA_USERNAME_FAILED } from '../AsaMessages';
import type { AaaProtocol } from '../aaa/AaaGroups';
import { WordCursor } from '../acl/WordCursor';
import { methodWords } from '../vpn/AsaVpnConfiguration';
import { userAttributeLines } from '../vpn/AsaGroupPolicies';
import type { AsaSession } from './AsaSession';
import { acceptableAsaPassword, hashedAsaPassword, matchesAsaPassword } from '../accounts/AsaSecrets';
import type { PasswordMinimum } from '../accounts/AsaPasswordPolicy';

const LOCKOUT_SEC = 600;
const UNTYPEABLE_SECRET = '\u0000';
const PRIVILEGE_MODES = ['exec', 'configure'];

const HOST_NAME = /^[A-Za-z_-][A-Za-z0-9_-]{0,62}$/;

const levelIn = (word: string, highest = 15): number | undefined => (/^\d+$/.test(word) && Number(word) <= highest ? Number(word) : undefined);

export class AsaAdministration implements AsaAdministrationHost {
  private selectedAccount?: string;

  constructor(private readonly fw: AsaFirewall, private readonly session: AsaSession, private readonly enterMode: (mode: string, user?: string) => void) {}

  private get vpnAttributes() { return this.fw.siteToSite().configuration.userAttributes; }

  private get state() { return this.fw.runningState(); }

  private secretFrom(words: WordCursor, forms: readonly string[]): string { return this.secretAdmitted(words, forms, () => true)!; }

  private secretAdmitted(words: WordCursor, forms: readonly string[], admits: (typed: string) => boolean): string | undefined {
    const typed = words.take();
    if (forms.some((form) => words.accept(form))) return typed;
    if (!acceptableAsaPassword(typed)) words.refuse();
    return admits(typed) ? hashedAsaPassword(typed) : undefined;
  }

  private get policy() { return this.state.passwordPolicy; }

  private isProtected(name: string): boolean { return this.policy.protectsOwnAccount && this.session.username === name; }

  deletesItself(): boolean { return this.isProtected(this.session.username) && this.state.accounts.has(this.session.username); }

  private keep(account: AsaAccount, known: AsaAccount | undefined): void {
    const { name, secret, nopassword, privilege } = account;
    this.state.accounts.set(name, secret === known?.secret ? account : { ...account, history: this.policy.historyAfter(known), changedAt: this.fw.localClockMs() });
    this.fw.applyAdminAccount({
      name, password: secret ?? (nopassword ? '' : UNTYPEABLE_SECRET),
      profile: privilege >= 15 ? 'super_admin' : 'prof_admin', vdoms: [], trustHosts: [],
    });
  }

  changePassword(old: string, fresh: string): string {
    const account = this.state.accounts.get(this.session.username);
    if (account === undefined || account.secret === null) return ASA_INVALID_INPUT;
    if (!matchesAsaPassword(account.secret, old)) return ASA_INVALID_PASSWORD;
    if (!acceptableAsaPassword(fresh)) return ASA_INVALID_INPUT;
    if (!this.policy.accepts(fresh, account, [...this.state.accounts.keys()], old)) return ASA_PASSWORD_AGAINST_POLICY;
    this.keep({ ...account, secret: hashedAsaPassword(fresh) }, account);
    return '';
  }

  changePasswordTyped(text: string): string {
    const words = WordCursor.of(text);
    words.accept('/silent');
    words.expect('old-password');
    const old = words.take();
    words.expect('new-password');
    const fresh = words.take();
    words.finish();
    return this.changePassword(old, fresh);
  }

  changePasswordPlan(line: string): CommandInteractionPlan | null {
    const typed = /^\S+(?:\s+\/silent)?(?:\s+old-password\s+(\S+))?$/.exec(line);
    return typed === null ? null : this.session.changePasswordPlan((old, fresh) => this.changePassword(old, fresh), typed[1]);
  }

  passwordHistory(hashes: string): string {
    const account = this.state.accounts.get(this.selectedAccount ?? '');
    if (account === undefined) return ASA_INVALID_INPUT;
    this.state.accounts.set(account.name, { ...account, history: hashes.split(',').map((each) => each.trim()) });
    return '';
  }

  passwordMinimum(key: PasswordMinimum, value: number | undefined): string { return this.policy.setMinimum(key, value) ? '' : ASA_INVALID_INPUT; }

  passwordLifetime(days: number): string { this.policy.lifetimeDays = days; return ''; }

  passwordReuse(interval: number | undefined): string { this.policy.reuseInterval = interval; return ''; }

  passwordUsernameCheck(on: boolean): string { this.policy.checksUsername = on; return ''; }

  passwordAuthenticate(on: boolean): string { this.policy.protectsOwnAccount = on; return ''; }

  username(text: string, present: boolean): string {
    const words = WordCursor.of(text);
    const name = words.take();
    if (words.peek() === 'attributes') return this.accountAttributes(name, words, present);
    if (!present) {
      if (this.isProtected(name)) return ASA_INVALID_INPUT;
      if (!this.state.accounts.delete(name)) return ASA_INVALID_INPUT;
      this.fw.removeAdminAccount(name);
      this.vpnAttributes.delete(name);
      return this.state.accounts.size === 0 && [...this.state.authentication.values()].some((method) => method.local) ? ASA_LOCAL_DATABASE_EMPTIED : '';
    }
    const known = this.state.accounts.get(name);
    let secret = known?.secret ?? null;
    let nopassword = known?.nopassword ?? false;
    let privilege = known?.privilege ?? 2;
    if (words.accept('password')) {
      if (known !== undefined && this.isProtected(name)) return ASA_OWN_PASSWORD;
      const chosen = this.secretAdmitted(words, ['pbkdf2', 'encrypted'], (typed) => this.policy.accepts(typed, known, [...this.state.accounts.keys(), name]));
      if (chosen === undefined) return `${ASA_PASSWORD_AGAINST_POLICY}\n${ASA_USERNAME_FAILED}`;
      secret = chosen;
      nopassword = false;
    } else if (words.accept('nopassword')) {
      secret = null;
      nopassword = true;
    }
    if (words.accept('privilege')) privilege = words.require((word) => levelIn(word));
    words.finish();
    this.keep({ ...known, name, secret, nopassword, privilege }, known);
    return '';
  }

  private accountAttributes(name: string, words: WordCursor, present: boolean): string {
    words.expect('attributes');
    words.finish();
    const account = this.state.accounts.get(name);
    if (account === undefined) return ASA_INVALID_INPUT;
    if (!present) {
      this.state.accounts.set(name, { ...account, serviceType: undefined });
      this.vpnAttributes.delete(name);
      return '';
    }
    this.selectedAccount = name;
    this.enterMode('config-username', name);
    return '';
  }

  serviceType(type: string | undefined): string {
    const account = this.state.accounts.get(this.selectedAccount ?? '');
    if (account === undefined) return ASA_INVALID_INPUT;
    this.state.accounts.set(account.name, { ...account, serviceType: ASA_ACCOUNT_SERVICE_TYPES.find((each) => each === type) });
    return '';
  }

  enablePassword(text: string): string {
    const words = WordCursor.of(text);
    const typed = words.take();
    const level = words.accept('level') ? words.require((word) => levelIn(word)) : 15;
    const digested = words.accept('pbkdf2') || words.accept('encrypted');
    words.finish();
    if (!digested && !acceptableAsaPassword(typed)) return ASA_INVALID_INPUT;
    this.state.enablePasswords.set(level, digested ? typed : hashedAsaPassword(typed));
    return '';
  }

  loginPassword(text: string | undefined): string {
    if (text === undefined) { this.state.loginPassword = null; return ''; }
    const words = WordCursor.of(text);
    const secret = this.secretFrom(words, ['encrypted']);
    words.finish();
    this.state.loginPassword = secret;
    return '';
  }

  private method(text: string, protocol?: AaaProtocol): AsaAaaMethod {
    const words = WordCursor.of(text);
    if (words.accept('LOCAL')) { words.finish(); return { local: true }; }
    const group = words.require((word) => {
      const known = this.fw.aaaServers().groups.get(word);
      return known !== undefined && (protocol === undefined || known.protocol === protocol) ? word : undefined;
    });
    const local = words.accept('LOCAL');
    words.finish();
    return { group, local };
  }

  authentication(service: string, method: string, present: boolean): string {
    const target = ASA_CONSOLES.find((each): each is AsaConsole => each === service)!;
    const typed = this.method(method);
    if (!present) return this.state.authentication.delete(target) ? '' : ASA_INVALID_INPUT;
    this.state.authentication.set(target, typed);
    return typed.local && this.state.accounts.size === 0 ? ASA_LOCAL_DATABASE_EMPTY : '';
  }

  commandAuthorization(text: string | undefined): string {
    this.state.commandAuthorization = text === undefined ? null : this.method(text, 'tacacs+');
    return '';
  }

  execAuthorization(text: string | undefined): string {
    if (text === undefined) { this.state.execAuthorization = null; return ''; }
    const words = WordCursor.of(text);
    const source = words.require((word) => (word === 'LOCAL' || word === 'authentication-server' ? word : undefined));
    const autoEnable = words.accept('auto-enable');
    words.finish();
    this.state.execAuthorization = { source, autoEnable };
    return '';
  }

  maxFailedLogins(count: string | undefined): string {
    const limit = count === undefined ? null : levelIn(count, 16);
    if (limit === undefined || limit === 0) return ASA_INVALID_INPUT;
    this.state.maxFailedLogins = limit;
    this.fw.setAdminLockout(limit ?? 0, LOCKOUT_SEC);
    return '';
  }

  privilege(text: string, present: boolean): string {
    const words = WordCursor.of(text);
    const typedForm = ['show', 'clear', 'configure', 'cmd'].find((form) => words.accept(form));
    const form = (typedForm === 'cmd' ? 'configure' : typedForm ?? null) as AsaCommandForm | null;
    words.expect('level');
    const level = words.require((word) => levelIn(word));
    const mode = words.accept('mode') ? words.require((word) => (PRIVILEGE_MODES.includes(word) || word.length > 2 ? word : undefined)) : null;
    words.expect('command');
    const command = words.take();
    words.finish();
    const rows = this.state.commandPrivileges;
    const at = rows.findIndex((row) => row.form === form && row.mode === mode && row.command === command);
    if (!present) {
      if (at < 0 || rows[at].level !== level) return ASA_INVALID_INPUT;
      rows.splice(at, 1);
      return '';
    }
    const row: AsaCommandPrivilege = { form, level, mode, command };
    if (at < 0) rows.push(row); else rows.splice(at, 1, row);
    return '';
  }

  showLocalUsers(lockedOnly: boolean): string {
    const rows = [...this.state.accounts.keys()].filter((name) => !lockedOnly || this.fw.adminIsLockedOut(name)).map((name) => {
      const attempts = String(this.fw.failedLoginsOf(name));
      return `    -${padToWidth(attempts, 20, 'right')}${' '.repeat(7)}${this.fw.adminIsLockedOut(name) ? 'Y' : 'N'}      ${name}`;
    });
    return ['Lock-time  Failed-attempts      Locked  User', ...rows].join('\n');
  }

  clearLocalUsers(what: 'lockout' | 'fail-attempts', text: string): string {
    const words = WordCursor.of(text);
    const everyone = words.accept('all');
    if (!everyone) words.expect('username');
    const names = everyone ? [...this.state.accounts.keys()] : [words.require((word) => (this.state.accounts.has(word) ? word : undefined))];
    words.finish();
    for (const name of names) {
      if (what === 'lockout' || !this.fw.adminIsLockedOut(name)) this.fw.forgetFailedLogins(name);
    }
    return '';
  }

  showCurrentPrivilege(): string {
    return [`Username : ${this.session.username}`, `Current privilege level : ${this.session.level}`, `Current Mode/s : ${this.session.modes()}`].join('\n');
  }

  nameAddress(text: string, present: boolean): string {
    const words = WordCursor.of(text);
    const address = words.require((word) => (isValidIPv4(word) ? word : undefined));
    if (!present) {
      const named = words.done() ? [...this.state.names].find(([, held]) => held === address)?.[0] : words.take();
      if (named !== undefined) this.state.nameDescriptions.delete(named);
      return named !== undefined && this.state.names.delete(named) ? '' : ASA_INVALID_INPUT;
    }
    if (isValidSubnetMask(address)) return ASA_INVALID_INPUT;
    const name = words.require((word) => (HOST_NAME.test(word) ? word : undefined));
    const description = words.accept('description') ? words.rest() : '';
    words.finish();
    for (const [held, at] of [...this.state.names]) if (at === address && held !== name) { this.state.names.delete(held); this.state.nameDescriptions.delete(held); }
    this.state.names.set(name, address);
    if (description === '') this.state.nameDescriptions.delete(name);
    else this.state.nameDescriptions.set(name, description);
    return '';
  }

  showNamed(on: boolean): string { this.state.namesShown = on; return ''; }

  lines(): { readonly early: readonly string[]; readonly late: readonly string[] } {
    const { state } = this;
    const passwords = [...state.enablePasswords].sort(([a], [b]) => a - b)
      .map(([level, secret]) => `enable password ${secret}${level === 15 ? '' : ` level ${level}`} pbkdf2`);
    const authorization = state.execAuthorization;
    return {
      early: [...passwords, ...(state.loginPassword === null ? [] : [`passwd ${state.loginPassword} encrypted`])],
      late: [
        ...ASA_CONSOLES.filter((service) => state.authentication.has(service)).map((service) => `aaa authentication ${service} console ${methodWords(state.authentication.get(service)!)}`),
        ...(state.commandAuthorization === null ? [] : [`aaa authorization command ${methodWords(state.commandAuthorization)}`]),
        ...(state.maxFailedLogins === null ? [] : [`aaa local authentication attempts max-fail ${state.maxFailedLogins}`]),
        ...(authorization === null ? [] : [`aaa authorization exec ${authorization.source}${authorization.autoEnable ? ' auto-enable' : ''}`]),
      ].map((line) => line.trimEnd()),
    };
  }

  accountLines(): readonly string[] {
    return [
      ...this.policy.lines(),
      ...[...this.state.accounts.values()].map((account) => `username ${account.name}${account.secret !== null ? ` password ${account.secret} pbkdf2` : account.nopassword ? ' nopassword' : ''} privilege ${account.privilege}`),
      ...[...this.state.accounts.values()].flatMap(({ name, serviceType, history = [] }) => {
        const attributes = [...(history.length === 0 ? [] : [` password-history ${history.join(',')}`]), ...userAttributeLines(this.vpnAttributes.get(name) ?? {}), ...(serviceType === undefined ? [] : [` service-type ${serviceType}`])];
        return attributes.length === 0 ? [] : [`username ${name} attributes`, ...attributes];
      }),
      ...this.state.commandPrivileges.map((row) => `privilege ${row.form === null ? '' : `${row.form === 'configure' ? 'cmd' : row.form} `}level ${row.level}${row.mode === null ? '' : ` mode ${row.mode}`} command ${row.command}`),
    ];
  }
}
