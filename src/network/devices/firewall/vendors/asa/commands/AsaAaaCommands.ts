import type { AsaAaaHost, AsaLdapSetting } from '@/cli/vendors/asa/asaAaaFamily';
import { isValidIPv4 } from '@/network/core/ip';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import type { CommandInteractionPlan, InteractionStep } from '@/shell/interaction/CommandInteraction';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INCOMPLETE, ASA_INVALID_INPUT } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';
import {
  AAA_PROTOCOLS, AaaGroup, AaaServer, DEFAULT_DEADTIME_MINUTES, DEFAULT_MAX_FAILURES, DEFAULT_WAIT_SEC, MOST_GROUPS, MOST_SERVERS,
  RADIUS_ACCOUNTING_PORT, RADIUS_AUTHENTICATION_PORT, LDAP_SERVER_TYPES, LdapAttributeMap, type AaaProtocol,
} from '../aaa/AaaGroups';
import { DEFAULT_HTTP_PROMPT, LOCAL_DATABASE, type TrafficService } from '../aaa/TrafficAccess';
import { asaClock } from '../AsaClock';
import type { AccountedConsole } from '../aaa/AdministratorAccess';

const FORCED: ReadonlyMap<string, boolean> = new Map([['active', true], ['fail', false]]);
const LONGEST_KEY = 127;
const LONGEST_PROMPT = 235;
const TEST_MARGIN_SEC = 2;
const ACCOUNTED: readonly AccountedConsole[] = ['serial', 'enable', 'telnet', 'ssh'];

const within = (least: number, most: number) => (word: string): number | undefined => (
  /^\d{1,6}$/.test(word) && Number(word) >= least && Number(word) <= most ? Number(word) : undefined);
const tagTyped = (word: string): string | undefined => (word.length <= 64 && word !== 'LOCAL' ? word : undefined);

interface Chosen { readonly group: AaaGroup; readonly server?: AaaServer }

export class AsaAaaCommands implements AsaAaaHost {
  private selected?: Chosen;
  private selectedMap?: LdapAttributeMap;

  constructor(
    private readonly fw: AsaFirewall,
    private readonly shell: { enter(mode: string): void; later(run: Promise<string>): string; configures(): boolean },
  ) {}

  private get servers() { return this.fw.aaaServers(); }

  private get state() { return this.fw.runningState(); }

  forgetSelection(): void { this.selected = undefined; this.selectedMap = undefined; }

  aaaServer(text: string, present: boolean): string {
    const words = WordCursor.of(text);
    if (present && FORCED.has(words.after(1) ?? '')) return this.forceState(words);
    if (!this.shell.configures()) return ASA_INVALID_INPUT;
    const tag = words.require(tagTyped);
    if (words.accept('protocol')) return this.groupLine(tag, words, present);
    const group = this.servers.groups.get(tag);
    if (group === undefined) return ASA_INVALID_INPUT;
    const typed = /^\((.+)\)$/.exec(words.peek() ?? '');
    if (typed !== null) words.take();
    const nameif = typed?.[1] ?? 'inside';
    if (this.fw.portNamed(nameif) === undefined) words.refuse();
    words.expect('host');
    const host = this.state.addressNamed(words.take());
    return present ? this.addServer(group, nameif, host, words) : this.removeServer(group, host);
  }

  private groupLine(tag: string, words: WordCursor, present: boolean): string {
    const protocol = words.require((word) => AAA_PROTOCOLS.find((each): each is AaaProtocol => each === word));
    words.finish();
    const known = this.servers.groups.get(tag);
    if (known !== undefined && known.protocol !== protocol) return ASA_INVALID_INPUT;
    if (!present) return known !== undefined && this.removeGroup(tag) ? '' : ASA_INVALID_INPUT;
    if (known === undefined && this.servers.groups.size >= MOST_GROUPS) return ASA_INVALID_INPUT;
    const group = known ?? new AaaGroup(tag, protocol);
    this.servers.groups.set(tag, group);
    this.selected = { group };
    this.shell.enter('config-aaa-server-group');
    return '';
  }

  private removeGroup(tag: string): boolean { return !this.fw.administrators().usesGroup(tag) && this.servers.groups.delete(tag); }

  private addServer(group: AaaGroup, nameif: string, host: string, words: WordCursor): string {
    const known = group.serverAt(host);
    const server = known ?? new AaaServer(nameif, host);
    if (known === undefined && group.servers.length >= MOST_SERVERS) return ASA_INVALID_INPUT;
    const key = words.done() || words.peek() === 'timeout' ? undefined : words.take().slice(0, LONGEST_KEY);
    const seconds = words.accept('timeout') ? words.require(within(1, 300)) : undefined;
    words.finish();
    if (key !== undefined) server.key = key;
    if (seconds !== undefined) server.timeoutSec = seconds;
    if (known === undefined) group.servers.push(server);
    this.selected = { group, server };
    this.shell.enter('config-aaa-server-host');
    return '';
  }

  private removeServer(group: AaaGroup, host: string): string {
    const at = group.servers.findIndex((server) => server.host === host);
    if (at < 0) return ASA_INVALID_INPUT;
    group.servers.splice(at, 1);
    return '';
  }

  groupSetting(setting: 'max-failed-attempts' | 'reactivation-mode' | 'accounting-mode', text: string | undefined): string {
    const group = this.selected?.group;
    if (group === undefined) return ASA_INVALID_INPUT;
    const words = WordCursor.of(text);
    if (text === undefined) this.restoreGroup(group, setting);
    else if (setting === 'max-failed-attempts') group.maxFailures = words.require(within(1, 5));
    else if (setting === 'accounting-mode') group.simultaneousAccounting = words.require((word) => ({ simultaneous: true, single: false }[word]));
    else if (words.accept('timed')) group.reactivation = { mode: 'timed' };
    else {
      words.expect('depletion');
      group.reactivation = { mode: 'depletion', deadtimeMinutes: words.accept('deadtime') ? words.require(within(0, 1440)) : DEFAULT_DEADTIME_MINUTES };
    }
    words.finish();
    return '';
  }

  private restoreGroup(group: AaaGroup, setting: string): void {
    if (setting === 'max-failed-attempts') group.maxFailures = DEFAULT_MAX_FAILURES;
    else if (setting === 'accounting-mode') group.simultaneousAccounting = false;
    else group.restoreReactivation();
  }

  private onServer(protocol: AaaProtocol | undefined, change: (server: AaaServer) => void): string {
    const { group, server } = this.selected ?? {};
    if (group === undefined || server === undefined || (protocol !== undefined && group.protocol !== protocol)) return ASA_INVALID_INPUT;
    change(server);
    return '';
  }

  serverKey(text: string | undefined): string {
    const words = WordCursor.of(text);
    if (text !== undefined && words.peek() === '0' && words.after(1) !== undefined) words.take();
    const key = text === undefined ? undefined : words.take().slice(0, LONGEST_KEY);
    words.finish();
    return this.onServer(undefined, (server) => { server.key = key; });
  }

  serverWait(which: 'timeout' | 'retry-interval', seconds: string | undefined): string {
    const wait = seconds === undefined ? DEFAULT_WAIT_SEC : Number(seconds);
    return this.onServer(undefined, (server) => {
      if (which === 'timeout') server.timeoutSec = wait;
      else server.retrySec = wait;
    });
  }

  serverPort(which: 'authentication-port' | 'accounting-port' | 'server-port', typed: string | undefined): string {
    const port = typed === undefined ? undefined : Number(typed);
    if (which === 'server-port') return this.selected?.group.protocol === 'radius' ? ASA_INVALID_INPUT : this.onServer(undefined, (server) => { server.serverPort = port; });
    return this.onServer('radius', (server) => {
      if (which === 'authentication-port') server.authenticationPort = port ?? RADIUS_AUTHENTICATION_PORT;
      else server.accountingPort = port ?? RADIUS_ACCOUNTING_PORT;
    });
  }

  ldapSetting(which: AsaLdapSetting, text: string | undefined): string {
    if (which === 'attributeMap' && text !== undefined && !this.servers.attributeMaps.has(text)) return ASA_INVALID_INPUT;
    if (which === 'serverType') {
      const type = LDAP_SERVER_TYPES.find((each) => each === text);
      return type === undefined && text !== undefined ? ASA_INVALID_INPUT : this.onServer('ldap', ({ ldap }) => { ldap.serverType = type ?? 'auto-detect'; });
    }
    return this.onServer('ldap', ({ ldap }) => {
      if (which === 'baseDn') ldap.baseDn = text ?? '';
      else if (which === 'subtree') ldap.subtree = text === 'subtree';
      else if (which === 'overSsl') ldap.overSsl = text !== undefined;
      else ldap[which] = text;
    });
  }

  trafficRule(service: TrafficService, acl: string, nameif: string, tag: string, present: boolean): string {
    const { rules } = this.fw.trafficAccess();
    const at = rules.findIndex((rule) => rule.service === service && rule.acl === acl && rule.nameif === nameif);
    if (!present) {
      if (at < 0 || rules[at].tag !== tag) return ASA_INVALID_INPUT;
      rules.splice(at, 1);
    } else {
      const protocol = this.servers.groups.get(tag)?.protocol;
      const serves = service === 'authentication' ? tag === LOCAL_DATABASE || protocol !== undefined : service === 'authorization' ? protocol === 'tacacs+' : protocol === 'tacacs+' || protocol === 'radius';
      if (!serves || this.fw.portNamed(nameif) === undefined || this.fw.accessPolicy().lists.get(acl)?.entries.every(({ entry }) => entry.kind !== 'standard') !== true) return ASA_INVALID_INPUT;
      if (at >= 0) rules.splice(at, 1);
      rules.push({ service, acl, nameif, tag });
    }
    this.fw.accessPolicy().refresh();
    this.fw.trafficAccess().changed();
    return '';
  }

  httpPrompt(text: string | undefined): string {
    if (text !== undefined && text.length > LONGEST_PROMPT) return ASA_INVALID_INPUT;
    this.fw.trafficAccess().httpPrompt = text ?? DEFAULT_HTTP_PROMPT;
    return '';
  }

  trafficLines(): string[] {
    const { rules, httpPrompt } = this.fw.trafficAccess();
    return [...rules.map(({ service, acl, nameif, tag }) => `aaa ${service} match ${acl} ${nameif} ${tag}`), ...(httpPrompt === DEFAULT_HTTP_PROMPT ? [] : [`auth-prompt prompt ${httpPrompt} `])];
  }

  showUsers(user: string | undefined): string {
    const traffic = this.fw.trafficAccess();
    const { type, seconds } = traffic.users.timeoutPolicy();
    const [absolute, inactivity] = type === 'hard-timeout' ? [seconds, 0] : [0, seconds];
    const count = (title: string, current: number, most: number): string => `${padToWidth(title, 27)}${padToWidth(String(current), 14)}${most}`;
    return [`${' '.repeat(24)}Current    Most Seen`, count('Authenticated Users', traffic.users.size(), traffic.mostUsers), count('Authen In Progress', traffic.inProgress, traffic.mostInProgress),
      ...traffic.users.list().filter((each) => user === undefined || each.user === user).flatMap((each) => [
        `user '${each.user}' at ${each.address}, authenticated (idle for ${asaClock(traffic.users.idleOf(each))})`, `   absolute   timeout: ${asaClock(absolute)}`, `   inactivity timeout: ${asaClock(inactivity)}`])].join('\n');
  }

  clearUsers(user: string | undefined): string { return this.fw.trafficAccess().forget(user) ? '' : ASA_INVALID_INPUT; }

  attributeMap(name: string, present: boolean): string {
    const { attributeMaps, groups } = this.servers;
    if (!present) {
      const used = [...groups.values()].some(({ servers }) => servers.some(({ ldap }) => ldap.attributeMap === name));
      return !used && attributeMaps.delete(name) ? '' : ASA_INVALID_INPUT;
    }
    if (!attributeMaps.has(name)) attributeMaps.set(name, new LdapAttributeMap());
    this.selectedMap = attributeMaps.get(name);
    this.shell.enter('config-ldap-attribute-map');
    return '';
  }

  mapName(attribute: string, cisco: string, present: boolean): string {
    const { names } = this.selectedMap!;
    if (present) names.set(attribute, cisco);
    else if (names.get(attribute) !== cisco || !names.delete(attribute)) return ASA_INVALID_INPUT;
    return '';
  }

  mapValue(attribute: string, typedFrom: string, typedTo: string, present: boolean): string {
    const { values } = this.selectedMap!;
    const [from, to] = [typedFrom, typedTo].map((text) => text.replace(/^"(.*)"$/, '$1'));
    const at = values.findIndex((each) => each.attribute === attribute && each.from === from);
    if (!present && (at < 0 || values[at].to !== to)) return ASA_INVALID_INPUT;
    if (at >= 0) values.splice(at, 1);
    if (present) values.push({ attribute, from, to });
    return '';
  }

  attributeMapLines(): string[] {
    const quoted = (text: string): string => (text.includes(' ') ? `"${text}"` : text);
    return [...this.servers.attributeMaps].flatMap(([name, { names, values }]) => [`ldap attribute-map ${name}`, ...[...names].map(([attribute, cisco]) => `  map-name  ${attribute} ${cisco}`),
      ...values.map(({ attribute, from, to }) => `  map-value ${attribute} ${quoted(from)} ${quoted(to)}`)]);
  }

  requireMessageAuthenticator(required: boolean): string { return this.onServer('radius', (server) => { server.requiresMessageAuthenticator = required; }); }

  mschapv2Capable(capable: boolean): string { return this.onServer('radius', (server) => { server.mschapv2 = capable; }); }

  private forceState(words: WordCursor): string {
    const group = words.require((word) => this.servers.groups.get(word));
    const active = words.require((word) => FORCED.get(word));
    words.expect('host');
    const server = words.require((word) => group.serverAt(this.state.addressNamed(word)));
    words.finish();
    if (active) server.reactivate(true);
    else server.fail(this.fw.now(), true);
    return '';
  }

  accounting(console: string, tag: string | undefined): string {
    const target = ACCOUNTED.find((each) => each === console);
    if (target === undefined || (tag !== undefined && ['ldap', undefined].includes(this.servers.groups.get(tag)?.protocol))) return ASA_INVALID_INPUT;
    if (tag === undefined) return this.state.accounting.delete(target) ? '' : ASA_INVALID_INPUT;
    this.state.accounting.set(target, tag);
    return '';
  }

  commandAccounting(text: string | undefined): string {
    if (text === undefined) { this.state.commandAccounting = null; return ''; }
    const words = WordCursor.of(text);
    const privilege = words.accept('privilege') ? words.require(within(0, 15)) : 0;
    const group = words.require((word) => (this.servers.groups.get(word)?.protocol === 'tacacs+' ? word : undefined));
    words.finish();
    this.state.commandAccounting = { group, privilege };
    return '';
  }

  clearConfiguration(tag: string | undefined): string {
    if (tag !== undefined) return this.removeGroup(tag) ? '' : ASA_INVALID_INPUT;
    for (const each of [...this.servers.groups.keys()]) this.removeGroup(each);
    this.servers.attributeMaps.clear();
    return '';
  }

  lines(): string[] { return [...this.attributeMapLines(), ...[...this.servers.groups.values()].flatMap((group) => group.lines())]; }

  accountingLines(): string[] {
    const { accounting, commandAccounting } = this.state;
    return [
      ...ACCOUNTED.filter((console) => accounting.has(console)).map((console) => `aaa accounting ${console} console ${accounting.get(console)}`),
      ...(commandAccounting === null ? [] : [`aaa accounting command ${commandAccounting.privilege === 0 ? '' : `privilege ${commandAccounting.privilege} `}${commandAccounting.group}`]),
    ];
  }

  testPlan(line: string): CommandInteractionPlan | null {
    const typed = /^test\s+aaa-server\s+authentication\s+(\S+)(.*)$/.exec(line);
    if (typed === null) return null;
    const [, tag, options] = typed;
    const missing = ([['host', 'Server IP Address or name: ', 'text'], ['username', 'Username: ', 'text'], ['password', 'Password: ', 'password']] as const)
      .filter(([option]) => !new RegExp(`\\s${option}\\s+\\S`).test(options));
    if (missing.length === 0) return null;
    return {
      steps: [
        ...missing.map(([option, prompt, kind]) => ({ kind, prompt, storeAs: option }) satisfies InteractionStep),
        {
          kind: 'run',
          run: async ({ values, exec, output }) => {
            output(await exec([`test aaa-server authentication ${tag}${options.trimEnd()}`, ...missing.map(([option]) => `${option} ${values.get(option) ?? ''}`)].join(' ')));
          },
        },
      ],
    };
  }

  testAuthentication(text: string): string {
    const words = WordCursor.of(text);
    const group = words.require((word) => this.servers.groups.get(word));
    const typed: Record<string, string> = {};
    while (!words.done()) {
      const option = words.require((word) => (['host', 'username', 'password'].includes(word) ? word : undefined));
      typed[option] = words.take();
    }
    if (typed.host === undefined || typed.username === undefined || typed.password === undefined) return ASA_INCOMPLETE;
    const server = group.serverAt(this.state.addressNamed(typed.host));
    if (server === undefined) return ASA_INVALID_INPUT;
    const attempting = `INFO: Attempting Authentication test to IP address <${server.host}> (timeout: ${server.timeoutSec + TEST_MARGIN_SEC} seconds)`;
    if (!server.active) return [attempting, 'ERROR: Authentication Server not responding: AAA Server has been removed'].join('\n');
    return this.shell.later(this.servers.test(group, server, typed.username, typed.password).then((verdict) => [
      attempting,
      verdict === undefined ? 'ERROR: Authentication Server not responding: No error'
        : verdict.accepted ? 'INFO: Authentication Successful' : 'ERROR: Authentication Rejected: AAA failure',
    ].join('\n')));
  }

  private chosen(text: string | undefined): readonly Chosen[] {
    const words = WordCursor.of(text);
    const everyone = [...this.servers.groups.values()];
    if (words.done()) return everyone.flatMap((group) => group.servers.map((server) => ({ group, server })));
    if (words.accept('protocol')) {
      const protocol = words.require((word) => AAA_PROTOCOLS.find((each) => each === word));
      words.finish();
      return everyone.filter((group) => group.protocol === protocol).flatMap((group) => group.servers.map((server) => ({ group, server })));
    }
    const group = words.require((word) => this.servers.groups.get(word));
    if (!words.accept('host')) { words.finish(); return group.servers.map((server) => ({ group, server })); }
    const server = words.require((word) => group.serverAt(this.state.addressNamed(word)));
    words.finish();
    return [{ group, server }];
  }

  showServers(text: string | undefined): string {
    this.servers.refresh();
    return this.chosen(text).map(({ group, server }) => this.view(group, server!)).join('\n\n');
  }

  clearStatistics(text: string | undefined): string {
    this.servers.clearStatistics(this.chosen(text).map(({ server }) => server!));
    return '';
  }

  private view({ tag, protocol }: AaaGroup, server: AaaServer): string {
    const { statistics } = server;
    const count = (label: string, value: number): string => `${padToWidth(label, 34)}${value}`;
    return [
      `Server Group: ${tag}`,
      `Server Protocol: ${protocol.toUpperCase()}`,
      `Server Address: ${isValidIPv4(server.host) ? server.host : this.fw.resolvedAddressOf(server.host) ?? server.host}`,
      `Server port: ${server.portFor(protocol)}`,
      `Server status: ${this.status(server)}`,
      count('Number of pending requests', statistics.pending),
      `${padToWidth('Average round trip time', 34)}${statistics.roundTrips === 0 ? 0 : Math.round(statistics.roundTripMs / statistics.roundTrips)}ms`,
      count('Number of authentication requests', statistics.authentications),
      count('Number of authorization requests', statistics.authorizations),
      count('Number of accounting requests', statistics.accountings),
      count('Number of retransmissions', statistics.retransmissions),
      count('Number of accepts', statistics.accepts),
      count('Number of rejects', statistics.rejects),
      count('Number of challenges', statistics.challenges),
      count('Number of malformed responses', 0),
      count('Number of bad authenticators', statistics.badAuthenticators),
      count('Number of timeouts', statistics.timeouts),
      count('Number of unrecognized responses', 0),
    ].join('\n');
  }

  private day(epochMs: number): string {
    const [time, zone, weekday, month, day] = this.fw.deviceClock().weekdayStamp(epochMs).split(' ');
    return `${time} ${zone}  ${weekday} ${month} ${day}`;
  }

  private status(server: AaaServer): string {
    const mark = server.adminInitiated ? ' (admin initiated)' : '';
    if (server.failedAt !== undefined) return `FAILED${mark}. Server disabled at ${this.day(server.failedAt)}`;
    const last = server.lastTransaction;
    return `ACTIVE${mark}. Last transaction ${last === undefined ? 'at Unknown' : `(${last.succeeded ? 'success' : 'failure'}) at ${this.day(last.at)}`}`;
  }
}
