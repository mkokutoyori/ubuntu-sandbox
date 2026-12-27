import type { LinuxIptablesManager } from '../LinuxIptablesManager';
import type { VirtualFileSystem } from '../VirtualFileSystem';
import { UFW_CONF, UFW_INIT_PROGRAM } from '../netfilter/UfwPackageFiles';
import { UFW_PROFILES_DIRECTORY } from './ApplicationProfileFiles';
import { UfwCrash, UfwError } from './UfwErrors';
import { isLogLevel, loggingChains, loggingRules, type LoggingRule, type UfwChains, type UfwLogLevel } from './UfwLogging';
import { parsePortAndProtocol, type ServicePortLookup } from './UfwServices';
import { portsOfProfile, readProfiles, type UfwProfile } from './UfwProfiles';
import { RULE_MATCH, type UfwRule } from './UfwRule';
import {
  chainSuffixOf, iptablesRulesOf, readRulesText, rulesFileText, USER_LIMIT_LOG, USER_LIMIT_LOG_TEXT, wordsOfIptablesRule, type ChainPrefix,
} from './UfwRulesText';
import { statusReport, type StatusView } from './UfwStatus';

const UFW_PROGRAM = '/usr/sbin/ufw';
const SHARED_RULES = '/usr/share/ufw/iptables';

const FILES = {
  defaults: '/etc/default/ufw',
  conf: UFW_CONF,
  apps: UFW_PROFILES_DIRECTORY,
  rules: '/etc/ufw/user.rules',
  before_rules: '/etc/ufw/before.rules',
  after_rules: '/etc/ufw/after.rules',
  rules6: '/etc/ufw/user6.rules',
  before6_rules: '/etc/ufw/before6.rules',
  after6_rules: '/etc/ufw/after6.rules',
  init: UFW_INIT_PROGRAM,
} as const;

const RULES_FILES = Object.values(FILES).filter((path) => path.endsWith('.rules'));
const NETFILTER_POLICIES = ['accept', 'drop', 'reject'];
const POLICY_TARGETS: Readonly<Record<string, string>> = { allow: 'ACCEPT', deny: 'DROP', reject: 'REJECT', skip: 'SKIP' };
const CHAIN_OF_DIRECTION: Readonly<Record<string, string>> = { incoming: 'INPUT', outgoing: 'OUTPUT', routed: 'FORWARD' };
const HOOKS = ['input', 'forward', 'output'] as const;

export type PolicyChain = 'input' | 'output' | 'forward';

export interface UfwMachine {
  readonly vfs: VirtualFileSystem;
  readonly iptables: LinuxIptablesManager;
  readonly ip6tables: LinuxIptablesManager;
  readonly uid: number;
  readonly services: ServicePortLookup;
  runProgram(command: string): { readonly output: string; readonly status: number };
  isUnderSsh(): boolean;
  addressesOf(interfaceName: string, v6: boolean): readonly string[];
  interfaceNames(): readonly string[];
  timestamp(): string;
}

export interface UfwConsole {
  say(text: string): void;
  warn(message: string): void;
  complain(text: string): void;
}

const basename = (path: string): string => path.slice(path.lastIndexOf('/') + 1);
const unquoted = (value: string): string => value.replace(/^["']+|["']+$/g, '');

export class UfwBackend {
  private readonly defaults = new Map<string, string>();
  private rules: UfwRule[] = [];
  private rules6: UfwRule[] = [];
  private readonly chains: UfwChains;
  readonly profiles: ReadonlyMap<string, UfwProfile>;

  constructor(private readonly machine: UfwMachine, private readonly console: UfwConsole, readonly dryRun: boolean) {
    this.checkFiles();
    this.readDefaults();
    this.readRules();
    this.profiles = readProfiles(machine.vfs, machine.services, (message) => console.warn(message));
    if (!machine.vfs.exists('/usr/sbin/iptables')) throw new UfwError("Couldn't determine iptables version");
    this.chains = loggingChains(this.usesIpv6);
  }

  get isEnabled(): boolean { return this.defaults.get('enabled') === 'yes'; }

  get usesIpv6(): boolean { return this.defaults.get('ipv6') === 'yes' && this.machine.vfs.exists('/proc/sys/net/ipv6'); }

  get allRules(): readonly UfwRule[] { return [...this.rules, ...this.rules6]; }

  get applicationPolicy(): string | undefined { return this.defaults.get('default_application_policy'); }

  private limitsRate(v6: boolean): boolean { return !v6 || (this.usesIpv6 && !this.dryRun); }

  private engine(v6: boolean): LinuxIptablesManager { return v6 ? this.machine.ip6tables : this.machine.iptables; }

  private checkFiles(): void {
    const { vfs, uid } = this.machine;
    if (uid !== 0) throw new UfwError('You need to be root to run this script');
    const warned = { owner: new Set<string>(), world: new Set<string>(), group: new Set<string>() };
    const once = (known: Set<string>, path: string, message: string): void => {
      if (known.has(path)) return;
      known.add(path);
      this.console.warn(message);
    };
    const profiles = vfs.listDirectory(FILES.apps);
    if (profiles === null) this.console.warn(`'${FILES.apps}' does not exist`);
    const own = (profiles ?? []).map(({ name }) => name).filter((name) => !name.startsWith('.')).map((name) => `${FILES.apps}/${name}`);
    for (const start of [...Object.values(FILES), UFW_PROGRAM, ...own]) {
      if (start === FILES.apps && profiles === null) continue;
      for (let path: string = start; ; path = path.slice(0, path.lastIndexOf('/')) || '/') {
        const inode = vfs.resolveInode(path);
        if (inode === null) throw new UfwError(`Couldn't stat '${path}'`);
        if (inode.uid !== 0) once(warned.owner, path, `uid is ${uid} but '${path}' is owned by ${inode.uid}`);
        if ((inode.permissions & 0o002) !== 0) once(warned.world, path, `${path} is world writable!`);
        if ((inode.permissions & 0o020) !== 0 && inode.gid !== 0) once(warned.group, path, `${path} is group writable!`);
        if (path === '/') break;
      }
    }
    for (const [key, path] of Object.entries(FILES)) {
      if (key !== 'apps' && vfs.resolveInode(path)?.type !== 'file') throw new UfwError(`'${key}' file '${path}' does not exist`);
    }
  }

  private linesOf(path: string): string[] {
    const text = this.machine.vfs.readFile(path);
    if (text === null) throw new UfwError(`Couldn't open '${path}' for reading`);
    return text.replace(/\n$/, '').split('\n');
  }

  private readDefaults(): void {
    for (const line of [FILES.defaults, FILES.conf].flatMap((path) => this.linesOf(path))) {
      if (!/^\w+="?\w+"?/.test(line)) continue;
      const [name, value] = line.trim().split('=');
      this.defaults.set(name.toLowerCase(), unquoted(value.toLowerCase()));
    }
    for (const chain of ['input', 'output', 'forward']) {
      const policy = this.defaults.get(`default_${chain}_policy`);
      if (policy === undefined) throw new UfwError(`Missing policy for '${chain}'`);
      if (!NETFILTER_POLICIES.includes(policy)) throw new UfwError(`Invalid policy '${policy}' for '${chain}'`);
    }
  }

  private readRules(): void {
    const read = (path: string, v6: boolean): UfwRule[] =>
      readRulesText(this.linesOf(path).join('\n'), v6, this.machine.services, (message) => this.console.warn(message));
    this.rules = read(FILES.rules, false);
    if (this.usesIpv6) this.rules6 = read(FILES.rules6, true);
  }

  private rewrite(path: string, text: string): void {
    if (this.machine.vfs.mayOpenForWrite(path, { append: true, truncate: false }) !== null) throw new UfwError(`'${path}' is not writable`);
    if (this.machine.vfs.writeFile(path, text, 0, 0, 0o022)) return;
    throw new UfwCrash([], 'OSError: [Errno 28] No space left on device');
  }

  private setDefault(path: string, option: string, value: string): void {
    const setting = `${option}=${value}`;
    let found = false;
    const lines = this.linesOf(path).map((line) => {
      if (!line.startsWith(`${option}=`)) return line;
      found = true;
      return setting;
    });
    this.rewrite(path, `${[...lines, ...(found ? [] : [setting])].join('\n')}\n`);
    this.defaults.set(option.toLowerCase(), unquoted(value.toLowerCase()));
  }

  setEnabled(enabled: boolean): void { this.setDefault(FILES.conf, 'ENABLED', enabled ? 'yes' : 'no'); }

  setDefaultApplicationPolicy(policy: string): string {
    if (!this.dryRun) this.setDefault(FILES.defaults, 'DEFAULT_APPLICATION_POLICY', `"${POLICY_TARGETS[policy]}"`);
    return `Default application policy changed to '${policy}'`;
  }

  setDefaultPolicy(policy: string, direction: string): string {
    if (!this.dryRun) {
      this.setDefault(FILES.defaults, `DEFAULT_${CHAIN_OF_DIRECTION[direction]}_POLICY`, `"${POLICY_TARGETS[policy]}"`);
      const [before, after] = policy === 'allow' ? ['UFW BLOCK', 'UFW ALLOW'] : ['UFW ALLOW', 'UFW BLOCK'];
      for (const path of [FILES.after_rules, FILES.after6_rules]) {
        const text = `${this.linesOf(path).join('\n')}\n`;
        this.rewrite(path, text.replaceAll(before, after));
      }
    }
    return `Default ${direction} policy changed to '${policy}'\n(be sure to update your rules accordingly)`;
  }

  defaultPolicy(chain: PolicyChain): string {
    return { accept: 'allow', reject: 'reject' }[this.defaults.get(`default_${chain}_policy`) ?? ''] ?? 'deny';
  }

  private get forwards(): boolean {
    const isOn = (path: string): boolean => (this.machine.vfs.readFile(path) ?? '').includes('1');
    if (isOn('/proc/sys/net/ipv4/ip_forward')) return true;
    return this.usesIpv6 && ['default', 'all'].some((name) => isOn(`/proc/sys/net/ipv6/conf/${name}/forwarding`));
  }

  status(view: StatusView): string {
    if (this.dryRun) return `> Checking iptables\n${this.usesIpv6 ? '> Checking ip6tables\n' : ''}`;
    for (const hook of ['input', 'output', 'forward']) {
      if (!this.machine.iptables.hasChain('filter', `ufw-user-${hook}`)) return 'Status: inactive';
      if (this.usesIpv6 && !this.machine.ip6tables.hasChain('filter', `ufw6-user-${hook}`)) throw new UfwError('problem running ip6tables');
    }
    const table = statusReport(this.allRules, view);
    if (view !== 'verbose') return `Status: active${table}`;
    const routed = this.forwards ? this.defaultPolicy('forward') : 'disabled';
    const level = this.defaults.get('loglevel');
    const logging = !isLogLevel(level) ? 'unknown' : level === 'off' ? 'off' : `on (${level})`;
    const application = { accept: 'allow', drop: 'deny', reject: 'reject' }[this.applicationPolicy ?? ''] ?? 'skip';
    return [
      'Status: active', `Logging: ${logging}`,
      `Default: ${this.defaultPolicy('input')} (incoming), ${this.defaultPolicy('output')} (outgoing), ${routed} (routed)`,
      `New profiles: ${application}${table}`,
    ].join('\n');
  }

  runningRules(report: string): string {
    if (this.dryRun) return '> Checking raw iptables\n> Checking raw ip6tables\n';
    const { items, items6 } = this.listedChains(report);
    const list = (listed: readonly string[], v6: boolean): string => {
      let shown = '';
      for (const item of listed) {
        const [table, chain] = item.split(':');
        const isBuiltin = chain !== undefined;
        if (isBuiltin) shown += `(${table}) `;
        const words = ['-n', '-v', '-x', '-L', ...(isBuiltin ? [chain, '-t', table] : report === 'raw' ? ['-t', table] : [item])];
        const { output, exitCode } = this.engine(v6 && !isBuiltin).execute(words);
        shown += `${output}${output.endsWith('\n') || output === '' ? '' : '\n'}${report === 'raw' ? '' : '\n'}`;
        if (exitCode !== 0) throw new UfwError(shown);
      }
      return shown;
    };
    const out = `IPV4 (${report}):\n${list(items, false)}`;
    return report === 'raw' || this.usesIpv6 ? `${out}\n\nIPV6:\n${list(items6, true)}` : out;
  }

  private listedChains(report: string): { readonly items: readonly string[]; readonly items6: readonly string[] } {
    const both = (names: readonly string[]): { items: string[]; items6: string[] } =>
      ({ items: names.map((name) => `ufw-${name}`), items6: names.map((name) => `ufw6-${name}`) });
    switch (report) {
      case 'raw': return { items: ['filter', 'nat', 'mangle', 'raw'], items6: ['filter', 'mangle', 'raw'] };
      case 'builtins': {
        const items6 = [
          'filter:INPUT', 'filter:FORWARD', 'filter:OUTPUT', 'mangle:PREROUTING', 'mangle:INPUT', 'mangle:FORWARD', 'mangle:OUTPUT',
          'mangle:POSTROUTING', 'raw:PREROUTING', 'raw:OUTPUT',
        ];
        return { items: [...items6, 'nat:PREROUTING', 'nat:POSTROUTING', 'nat:OUTPUT'], items6 };
      }
      case 'user': {
        const { items, items6 } = both(HOOKS.map((hook) => `user-${hook}`));
        const limits = both(['user-limit-accept', 'user-limit']);
        return { items: [...items, ...limits.items], items6: [...items6, ...(this.limitsRate(true) ? limits.items6 : [])] };
      }
      case 'logging':
        return both([...HOOKS.flatMap((hook) => ['before', 'user', 'after'].map((place) => `${place}-logging-${hook}`)), 'logging-allow', 'logging-deny']);
      default: return both(HOOKS.map((hook) => `${report}-${hook}`));
    }
  }

  stop(): void { this.runInit('force-stop'); }

  start(): void {
    this.runInit('start');
    if (this.dryRun) return;
    const level = this.defaults.get('loglevel');
    const wrapped = (run: () => void, message: string): void => {
      try { run(); } catch { throw new UfwError(message); }
    };
    if (isLogLevel(level)) wrapped(() => this.updateLogging(level), 'Could not load logging rules');
    else wrapped(() => this.setLogLevel('low'), 'Could not set LOGLEVEL');
  }

  private runInit(verb: 'start' | 'force-stop'): void {
    if (this.dryRun) {
      this.console.say('> running ufw-init\n');
      return;
    }
    const { output, status } = this.machine.runProgram(`${FILES.init} ${verb}`);
    if (status !== 0) throw new UfwError(`problem running ufw-init\n${output}`);
  }

  setLogLevel(level: string): string {
    if (level !== 'on' && !isLogLevel(level)) throw new UfwError(`Invalid log level '${level}'`);
    const present = this.defaults.get('loglevel');
    const chosen = level !== 'on' ? level : present === undefined || present === 'off' ? 'low' : present;
    this.setDefault(FILES.conf, 'LOGLEVEL', chosen);
    this.updateLogging(chosen);
    return chosen === 'off' ? 'Logging disabled' : 'Logging enabled';
  }

  private loggingRulesAt(level: string | undefined): { readonly level: UfwLogLevel; readonly rules: readonly LoggingRule[] } {
    if (!isLogLevel(level)) throw new UfwError(`Invalid log level '${level ?? ''}'`);
    return { level, rules: loggingRules(level, this.chains, (hook) => this.defaultPolicy(hook)) };
  }

  private inChain(chain: string, words: readonly string[], failOk = false): void {
    const { exitCode } = this.engine(chain.startsWith('ufw6')).execute([...words]);
    if (exitCode !== 0 && !failOk) throw new UfwError(`Could not perform '${words.join(' ')}'`);
  }

  private updateLogging(level: string): void {
    if (this.dryRun) return;
    const { rules } = this.loggingRulesAt(level);
    this.writeRules(false);
    this.writeRules(true);
    if (!this.isEnabled) return;
    const { before, user, after, misc } = this.chains;
    try {
      for (const chain of [...before, ...user, ...after, ...misc]) this.inChain(chain, ['-L', chain, '-n']);
      for (const chain of [...before, ...after, ...misc]) this.emptied(chain);
      for (const { chain, words, deletedFirst } of rules) {
        if (deletedFirst === true) this.inChain(chain, ['-D', ...words.slice(1)], true);
        this.inChain(chain, words, words[0] === '-D');
      }
    } catch (error) {
      if (!(error instanceof UfwError)) throw error;
      throw new UfwError('Could not update running firewall');
    }
    for (const chain of ['ufw-user-limit', ...(this.limitsRate(true) ? ['ufw6-user-limit'] : [])]) {
      const rule = [chain, ...USER_LIMIT_LOG, `${USER_LIMIT_LOG_TEXT} `];
      this.inChain(chain, ['-D', ...rule], true);
      if (this.defaults.get('loglevel') !== 'off') this.inChain(chain, ['-I', ...rule], true);
    }
  }

  private emptied(chain: string): void {
    this.inChain(chain, ['-F', chain]);
    this.inChain(chain, ['-Z', chain]);
  }

  private writeRules(v6: boolean): void {
    const path = v6 ? FILES.rules6 : FILES.rules;
    const { level, rules: logging } = this.loggingRulesAt(this.defaults.get('loglevel'));
    const text = rulesFileText(v6 ? this.rules6 : this.rules, { prefix: v6 ? 'ufw6' : 'ufw', rateLimits: this.limitsRate(v6), level, logging });
    if (this.dryRun) this.console.say(text);
    else this.rewrite(path, text);
  }

  private needsReload(v6: boolean): boolean {
    if (this.dryRun) return false;
    const prefix = v6 ? 'ufw6' : 'ufw';
    return ['input', 'output', 'forward', ...(this.limitsRate(v6) ? ['limit', 'limit-accept'] : [])]
      .some((chain) => !this.engine(v6).hasChain('filter', `${prefix}-user-${chain}`));
  }

  reloadUserRules(): void {
    if (this.dryRun) {
      this.console.say(`> | iptables-restore\n${this.usesIpv6 ? '> | ip6tables-restore\n' : ''}`);
      return;
    }
    if (!this.isEnabled) return;
    try {
      for (const chain of this.chains.user) this.emptied(chain);
    } catch {
      throw new UfwError('problem running');
    }
    for (const v6 of this.usesIpv6 ? [false, true] : [false]) {
      const { output, exitCode } = this.engine(v6).executeRestore(this.machine.vfs.readFile(v6 ? FILES.rules6 : FILES.rules) ?? '', { noflush: true });
      if (exitCode === 0) continue;
      this.console.complain(`${output}\n`);
      throw new UfwError(`problem running ${v6 ? 'ip6tables' : 'iptables'}`);
    }
  }

  setRule(rule: UfwRule): string {
    if (rule.v6 && !this.usesIpv6) throw new UfwError('Adding IPv6 rule failed: IPv6 not enabled');
    if (rule.action === 'limit' && !this.limitsRate(rule.v6)) return `Skipping unsupported ${rule.v6 ? 'IPv6' : 'IPv4'} '${rule.action}' rule`;
    if (rule.multi && rule.protocol !== 'udp' && rule.protocol !== 'tcp') throw new UfwError("Must specify 'tcp' or 'udp' with multiple ports");
    const rules = rule.v6 ? this.rules6 : this.rules;
    if (rule.position < 0 || rule.position > rules.length) throw new UfwError(`Invalid position '${rule.position}'`);
    if (rule.position > 0 && rule.remove) throw new UfwError('Cannot specify insert and delete');
    rule.normalize();
    const label = rule.v6 ? ' (v6)' : '';
    const placed = placeRule(rules, rule);
    if (placed.inserted && placed.matches > 0) return `Skipping inserting existing rule${label}`;
    if (!placed.inserted) {
      if (!placed.found && !rule.remove) placed.rules.push(rule.copy());
      if (!placed.found && rule.remove && !this.dryRun) return `Could not delete non-existent rule${label}`;
      if (placed.found && !rule.remove && !placed.modified) return `Skipping adding existing rule${label}`;
    }
    if (rule.v6) this.rules6 = placed.rules;
    else this.rules = placed.rules;
    this.writeRules(rule.v6);
    if (!this.isEnabled || this.dryRun) return `Rules updated${label}`;
    if (placed.modified || this.needsReload(rule.v6) || placed.inserted) {
      this.reloadUserRules();
      return `${placed.inserted ? 'Rule inserted' : 'Rule updated'}${label}`;
    }
    if (placed.found && rule.remove) {
      this.reloadUserRules();
      return `Rule deleted${label}`;
    }
    if (placed.found || rule.remove) return `Rules updated${label}`;
    this.append(rule);
    return `Rule added${label}`;
  }

  private append(rule: UfwRule): void {
    const prefix: ChainPrefix = rule.v6 ? 'ufw6' : 'ufw';
    const engine = this.engine(rule.v6);
    if (!engine.hasChain('filter', `${prefix}-user-${chainSuffixOf(rule)}`)) throw new UfwError('Could not update running firewall');
    for (const formatted of iptablesRulesOf(rule, prefix)) {
      const words = wordsOfIptablesRule(formatted);
      const { output, exitCode } = engine.execute(words);
      if (exitCode !== 0) this.console.complain(`${output}\n`);
      if (/^-A +ufw6?-user-[a-z-]+/.test(formatted)) engine.execute(['-D', words[1], '-j', 'RETURN']);
    }
  }

  rulesOfTemplate(template: UfwRule): UfwRule[] {
    const portsOf = (name: string): string[] | null => {
      const profile = this.profiles.get(name);
      return profile === undefined ? null : portsOfProfile(profile);
    };
    const derived = (from: UfwRule, side: 'dst' | 'src', entry: string): UfwRule => {
      const [port, protocol] = parsePortAndProtocol(entry);
      const rule = from.copy();
      const name = side === 'dst' ? 'dapp' : 'sapp';
      rule[name] = '';
      rule.setProtocol(protocol);
      rule.setPort(port, side);
      rule[name] = template[name];
      return rule;
    };
    const [destinations, sources] = [portsOf(template.dport), portsOf(template.sport)];
    let rules: UfwRule[] = [];
    if (destinations !== null && sources !== null) {
      rules = destinations.flatMap((entry) => {
        const rule = derived(template, 'dst', entry);
        if (template.dport === template.sport) return [derived(rule, 'src', entry)];
        return sources.map((source) => {
          const both = derived(rule, 'src', source);
          if (both.protocol === 'any') both.setProtocol(rule.protocol);
          return both;
        });
      });
    } else if (sources !== null) rules = sources.map((entry) => derived(template, 'src', entry));
    else if (destinations !== null) rules = destinations.map((entry) => derived(template, 'dst', entry));
    if (rules.length === 0) throw new UfwError('No rules found for application profile');
    return rules;
  }

  rulesOfSystem(template: UfwRule, v6: boolean): UfwRule[] {
    const normalized = template.copy();
    normalized.setV6(v6);
    normalized.normalize();
    const tuple = normalized.applicationTuple();
    return (v6 ? this.rules6 : this.rules).map((rule) => {
      const candidate = rule.copy();
      candidate.normalize();
      return candidate;
    }).filter((rule) => rule.applicationTuple() === tuple);
  }

  updateApplicationRules(profile: string): { readonly message: string; readonly found: boolean } {
    const updated: UfwRule[] = [];
    let last = '';
    let found = false;
    for (const rule of this.allRules) {
      if (rule.dapp !== profile && rule.sapp !== profile) {
        updated.push(rule);
        continue;
      }
      const tuple = rule.applicationTuple();
      if (tuple === last) continue;
      const template = rule.copy();
      template.setProtocol('any');
      if (template.dapp !== '') template.setPort(template.dapp, 'dst');
      if (template.sapp !== '') template.setPort(template.sapp, 'src');
      for (const renewed of this.rulesOfTemplate(template)) {
        renewed.normalize();
        updated.push(renewed);
      }
      last = tuple;
      found = true;
    }
    if (!found) return { message: '', found };
    this.rules = updated.filter(({ v6 }) => !v6);
    this.rules6 = updated.filter(({ v6 }) => v6);
    try {
      this.writeRules(false);
      this.writeRules(true);
    } catch {
      throw new UfwError("Couldn't update application rules");
    }
    return { message: `Rules updated for profile '${profile}'`, found };
  }

  profileNamed(name: string): string {
    if (this.profiles.has(name)) return name;
    const matches = [...this.profiles.keys()].filter((known) => known.toLowerCase() === name.toLowerCase());
    if (matches.length === 1) return matches[0];
    throw new UfwError(matches.length > 1 ? `Found multiple matches for '${name}'. Please use exact profile name` : `Could not find a profile matching '${name}'`);
  }

  private static numbered(rules: readonly UfwRule[]): UfwRule[] {
    const seen = new Set<string>();
    return rules.filter((rule) => {
      const tuple = rule.applicationTuple();
      if (tuple === '') return true;
      if (seen.has(tuple)) return false;
      seen.add(tuple);
      return true;
    });
  }

  countOf(v6: boolean): number { return UfwBackend.numbered(v6 ? this.rules6 : this.rules).length; }

  ruleNumbered(number: number): UfwRule | undefined { return UfwBackend.numbered(this.allRules)[number - 1]; }

  positionInOtherFamily(position: number, v6: boolean): number {
    const own = v6 ? this.rules6 : this.rules;
    if (position > own.length || position < 1) throw new UfwCrash([], 'ValueError');
    const leading = own.slice(0, position);
    const offset = leading.length - UfwBackend.numbered(leading).length;
    const sought = own[position - 1 + offset].copy();
    sought.setV6(!v6);
    return (v6 ? this.rules : this.rules6).findIndex((rule) => rule.match(sought) === RULE_MATCH.exact) + 1;
  }

  matching(rule: UfwRule): number[] {
    return this.allRules.flatMap((known, index) =>
      (rule.isCoveredBy(known, (name, v6) => this.machine.addressesOf(name, v6).at(-1) ?? null) ? [index + 1] : []));
  }

  reset(): string {
    const { vfs } = this.machine;
    for (const path of RULES_FILES) {
      const shared = `${SHARED_RULES}/${basename(path)}`;
      if (vfs.resolveInode(shared)?.type !== 'file') throw new UfwError(`Could not find '${shared}'. Aborting`);
    }
    const stamp = this.machine.timestamp();
    for (const path of RULES_FILES) {
      if (vfs.exists(`${path}.${stamp}`)) throw new UfwError(`'${path}.${stamp}' already exists. Aborting`);
    }
    let report = '';
    const modes = RULES_FILES.map((path) => {
      report += `Backing up '${basename(path)}' to '${path}.${stamp}'\n`;
      const mode = vfs.resolveInode(path)?.permissions ?? 0o640;
      vfs.rename(path, `${path}.${stamp}`);
      return mode;
    });
    RULES_FILES.forEach((path, index) => {
      vfs.writeFile(path, vfs.readFile(`${SHARED_RULES}/${basename(path)}`) ?? '', 0, 0, 0o022);
      vfs.chmod(path, modes[index]);
      if ((modes[index] & 0o002) !== 0) report += `WARN: '${path}' is world writable`;
      else if ((modes[index] & 0o004) !== 0) report += `WARN: '${path}' is world readable`;
    });
    return report;
  }
}

interface PlacedRule {
  readonly rules: UfwRule[];
  readonly found: boolean;
  readonly modified: boolean;
  readonly inserted: boolean;
  readonly matches: number;
}

function placeRule(rules: readonly UfwRule[], rule: UfwRule): PlacedRule {
  const placed: UfwRule[] = [];
  let [found, modified, inserted, matches] = [false, false, false, 0];
  let { position } = rule;
  let last = ['', '', '', ''];
  rules.forEach((known, index) => {
    known.normalize();
    const current = [known.dst, known.src, known.dapp, known.sapp];
    if (index + 1 === position) {
      const followsPlainRule = last[2] === '' && last[3] === '' && index > 0;
      const isPlainRule = current[2] === '' && current[3] === '';
      if (followsPlainRule || isPlainRule || last.some((field, at) => field !== current[at])) {
        inserted = true;
        placed.push(rule.copy());
      } else position += 1;
    }
    last = current;
    const match = known.match(rule);
    if (match !== RULE_MATCH.none) matches += 1;
    if (match === RULE_MATCH.exact && !found && !inserted) {
      found = true;
      if (!rule.remove) placed.push(rule.copy());
    } else if (match === RULE_MATCH.otherComment && rule.remove && rule.comment === '') {
      found = true;
    } else if ((match === RULE_MATCH.otherAction || match === RULE_MATCH.otherComment) && !rule.remove && !inserted) {
      found = true;
      modified = true;
      placed.push(rule.copy());
    } else placed.push(known);
  });
  return { rules: placed, found, modified, inserted, matches };
}
