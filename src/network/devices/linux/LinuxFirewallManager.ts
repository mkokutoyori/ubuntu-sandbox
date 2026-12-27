/**
 * LinuxFirewallManager — UFW (Uncomplicated Firewall) state manager.
 *
 * UFW is a FRONTEND to iptables. It does NOT maintain its own packet filtering
 * engine. Instead, every UFW rule is translated into real iptables rules that
 * are injected into LinuxIptablesManager via its programmatic API.
 *
 * Architecture (like real Linux):
 *   ufw allow 22/tcp
 *     → creates iptables rule: -A ufw-user-input -p tcp --dport 22 -j ACCEPT
 *     → injects it into LinuxIptablesManager filter table
 *   ufw enable
 *     → creates ufw-* chains in iptables filter table
 *     → sets up jumps from INPUT/OUTPUT to ufw chains
 *     → sets INPUT/OUTPUT default policies based on ufw defaults
 *   ufw disable
 *     → removes ufw chains from iptables
 *     → resets INPUT/OUTPUT policies to ACCEPT
 *
 * Packet filtering is ALWAYS done by LinuxIptablesManager.filterPacket().
 * UFW never evaluates packets directly.
 */


import { loadSysctlFile } from './commands/net/Sysctl';
import type { VirtualFileSystem } from './VirtualFileSystem';
import { LinuxIptablesManager } from './LinuxIptablesManager';
import {
  UFW_DELETED_CHAINS, UFW_FLUSHED_CHAINS, ufwBuiltinPolicies, ufwLoggingRules, ufwPolicyChains, ufwPrimaryChains, ufwRateLimitRules,
  setUfwDefault, ufwUserChains, ufwUserJumps, type UfwLogLevel, type UfwPolicies, type UfwPolicyTarget,
  UFW_PROCEED, UFW_RULES_FILES, UFW_SHARED_RULES_DIRECTORY, ufwAnswerIsYes, wrapUfwText,
} from './netfilter/UfwInit';
import { simulationDate } from '@/network/core/SystemClock';
import { formatLocalTime } from './system/SystemInfo';
import type { ListFormat } from './LinuxIptablesManager';
import { IPAddress, IPv6Address } from '@/network/core/types';
import { renderTable, UFW_STATUS_TABLE, type TableColumn } from '@/network/devices/shells/cli/TextTable';

// Re-export types from LinuxIptablesManager for backward compatibility
export type { FirewallVerdict, PacketInfo } from './LinuxIptablesManager';

// ─── Service name → port mapping ─────────────────────────────────────
const SERVICE_PORTS: Record<string, { port: string; proto: string }> = {
  ssh: { port: '22', proto: 'tcp' },
  http: { port: '80', proto: 'tcp' },
  https: { port: '443', proto: 'tcp' },
  ftp: { port: '21', proto: 'tcp' },
  smtp: { port: '25', proto: 'tcp' },
  dns: { port: '53', proto: '' },
  pop3: { port: '110', proto: 'tcp' },
  imap: { port: '143', proto: 'tcp' },
  ntp: { port: '123', proto: 'udp' },
  mysql: { port: '3306', proto: 'tcp' },
  postgresql: { port: '5432', proto: 'tcp' },
  redis: { port: '6379', proto: 'tcp' },
  telnet: { port: '23', proto: 'tcp' },
};

// ─── App profiles ────────────────────────────────────────────────────
// PRD-Iptables-UFW.md Phase 6 (objectif B.4): profiles are read from
// /etc/ufw/applications.d/* in the VFS (see readAppProfilesFromVfs), not
// from a static object here — real ufw scans that directory literally.
// Without a VFS (unit tests that construct this class directly), there is
// simply nowhere to read profiles from, matching reality.
interface AppProfile { title: string; description: string; ports: string }

// ─── Types ───────────────────────────────────────────────────────────

type Action = 'ALLOW' | 'DENY' | 'REJECT' | 'LIMIT';
type RuleDirection = 'in' | 'out';
type DefaultPolicy = 'allow' | 'deny' | 'reject';

type RuleWriteOutcome =
  | 'added' | 'updated' | 'inserted' | 'deleted'
  | 'skipped-existing' | 'skipped-inserting' | 'absent';

const HOOKS = ['input', 'forward', 'output'] as const;

const REFILLED_CHAINS: readonly string[] = [
  ...HOOKS.flatMap((hook) => [`ufw-user-${hook}`, `ufw-user-logging-${hook}`, `ufw-before-logging-${hook}`, `ufw-after-logging-${hook}`]),
  'ufw-user-limit', 'ufw-user-limit-accept', 'ufw-logging-deny', 'ufw-logging-allow',
];

const RAW_TABLES = ['filter', 'nat', 'mangle', 'raw'] as const;
const RAW_TABLES6 = ['filter', 'mangle', 'raw'] as const;

const BUILTIN_CHAINS: readonly string[] = ['INPUT', 'FORWARD', 'OUTPUT'];
const BEFORE_CHAINS: readonly string[] = HOOKS.map(h => `ufw-before-${h}`);
const AFTER_CHAINS: readonly string[] = HOOKS.map(h => `ufw-after-${h}`);
const USER_CHAINS: readonly string[] = [
  ...HOOKS.map(h => `ufw-user-${h}`), 'ufw-user-limit-accept', 'ufw-user-limit',
];
const LOGGING_CHAINS: readonly string[] = [
  ...HOOKS.flatMap(h => [
    `ufw-before-logging-${h}`, `ufw-user-logging-${h}`, `ufw-after-logging-${h}`,
  ]),
  'ufw-logging-allow', 'ufw-logging-deny',
];

function chainFor(v6: boolean, chain: string): string {
  return v6 ? chain.replace(/^ufw-/, 'ufw6-') : chain;
}

function scriptFor(v6: boolean, script: string): string {
  return v6 ? script.replace(/\bufw-/g, 'ufw6-') : script;
}

function limitRules(
  spec: Partial<Parameters<typeof LinuxIptablesManager.createRule>[0]>,
  v6: boolean,
): ReturnType<typeof LinuxIptablesManager.createRule>[] {
  const listOptions = (): [string, string][] => [
    ['--name', 'DEFAULT'],
    ['--mask', v6 ? 'ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff' : '255.255.255.255'],
    ['--rsource', ''],
  ];
  const isNew = (): { module: string; options: Map<string, string> } =>
    ({ module: 'conntrack', options: new Map([['--ctstate', 'NEW']]) });

  const record = LinuxIptablesManager.createRule({ ...spec });
  record.matches.push(isNew(), {
    module: 'recent',
    options: new Map<string, string>([['--set', ''], ...listOptions()]),
  });

  const reject = LinuxIptablesManager.createRule({ ...spec, target: chainFor(v6, 'ufw-user-limit') });
  reject.matches.push(isNew(), {
    module: 'recent',
    options: new Map<string, string>([
      ['--update', ''], ['--seconds', '30'], ['--hitcount', '6'], ...listOptions(),
    ]),
  });

  const accept = LinuxIptablesManager.createRule({ ...spec, target: chainFor(v6, 'ufw-user-limit-accept') });
  return [record, reject, accept];
}

const LIVE_RULE_MESSAGE: Readonly<Record<RuleWriteOutcome, string>> = {
  added: 'Rule added',
  updated: 'Rule updated',
  inserted: 'Rule inserted',
  deleted: 'Rule deleted',
  'skipped-existing': 'Skipping adding existing rule',
  'skipped-inserting': 'Skipping inserting existing rule',
  absent: 'Could not delete non-existent rule',
};

function attributes(rule: UfwRule, numbered: boolean): string {
  const attribs: string[] = [];
  if (rule.log) attribs.push(rule.log);
  if (numbered && rule.direction === 'out' && !rule.route) attribs.push('out');
  return attribs.length > 0 ? ` (${attribs.join(', ')})` : '';
}

interface StatusRow {
  readonly group: number;
  readonly num: string;
  readonly to: string;
  readonly action: string;
  readonly from: string;
  readonly comment: string;
}

interface UfwRule {
  action: Action;
  direction: RuleDirection;
  port: string;       // e.g. '22/tcp', '80/tcp', '53', '6000:6007/tcp'
  from: string;       // e.g. 'Anywhere', '192.168.1.100', '10.0.0.0/24'
  to: string;         // e.g. 'Anywhere', '192.168.1.1'
  iface: string;      // e.g. '', 'eth0', 'ens33' — empty = all interfaces
  v6: boolean;        // IPv6 duplicate rule
  comment: string;    // optional comment
  fromPort?: string;  // source port or range, empty = any
  proto?: string;     // explicit protocol when the rule names no destination port
  log?: 'log' | 'log-all';
  route: boolean;     // true = route rule (FORWARD chain) vs normal rule (INPUT/OUTPUT)
  outIface?: string;
}

class UfwInvalidCommand extends Error {}

export interface UfwInvocation {
  readonly stdin?: string;
  readonly underSsh?: boolean;
}


// ─── Manager ─────────────────────────────────────────────────────────

export class LinuxFirewallManager {
  private vfs: VirtualFileSystem | null = null;
  private iptables: LinuxIptablesManager;
  private ip6tables: LinuxIptablesManager;
  private enabled = false;
  private rules: UfwRule[] = [];
  private defaultIncoming: DefaultPolicy = 'deny';
  private defaultOutgoing: DefaultPolicy = 'allow';
  private defaultRouted: DefaultPolicy = 'deny';
  private defaultApplication: DefaultPolicy | 'skip' = 'skip';
  // Real ufw ships ufw.conf with LOGLEVEL=low from the first install.
  private logging = true;
  private loggingLevel = 'low';

  constructor(vfs: VirtualFileSystem | undefined, iptables: LinuxIptablesManager, ip6tables: LinuxIptablesManager) {
    if (vfs) this.vfs = vfs;
    this.iptables = iptables;
    this.ip6tables = ip6tables;
  }

  /** Check whether UFW is currently enabled. */
  isEnabled(): boolean {
    return this.enabled;
  }

  /** Get the iptables manager (for direct access) */
  getIptables(): LinuxIptablesManager {
    return this.iptables;
  }

  /**
   * Execute a ufw subcommand. Returns output string.
   */
  execute(args: string[], invocation: UfwInvocation = {}): string {
    return this.executeWithStatus(args, invocation).output;
  }

  executeWithStatus(args: string[], invocation: UfwInvocation = {}): { output: string; exitCode: number } {
    try {
      const output = this.confirmedDispatch(args, invocation);
      return { output, exitCode: output.startsWith('ERROR') ? 1 : 0 };
    } catch (error) {
      if (error instanceof UfwInvalidCommand) return { output: this.showUsage(), exitCode: 1 };
      throw error;
    }
  }

  private confirmedDispatch(args: string[], invocation: UfwInvocation): string {
    const command = LinuxFirewallManager.withoutForce(args);
    const prompt = this.confirmationPrompt(args, invocation.underSsh ?? false);
    if (prompt === null) return this.dispatch(command);
    const answer = (invocation.stdin ?? '').split('\n', 1)[0];
    return `${prompt}${ufwAnswerIsYes(answer) ? this.dispatch(command) : 'Aborted'}`;
  }

  private static withoutForce(args: string[]): string[] {
    return /^(--force|-f)$/i.test(args[0] ?? '') ? args.slice(1) : args;
  }

  confirmationPrompt(typed: string[], underSsh: boolean): string | null {
    const args = LinuxFirewallManager.withoutForce(typed);
    if (args !== typed) return null;
    const sub = args[0]?.toLowerCase();
    if (sub === 'enable' && args.length === 1) {
      return underSsh ? `Command may disrupt existing ssh connections. ${UFW_PROCEED}` : null;
    }
    if (sub === 'reset' && args.length === 1) {
      const ssh = underSsh ? 'This may disrupt existing ssh connections. ' : '';
      return wrapUfwText(`Resetting all rules to installed defaults. ${ssh}${UFW_PROCEED}`);
    }
    if (sub === 'delete' && args.length === 2) {
      const target = this.numberedRule(args[1]);
      if (target === null) return null;
      return `Deleting:\n ${target.route ? 'route ' : ''}${this.ruleCommand(target)}\n${UFW_PROCEED}`;
    }
    return null;
  }

  private numberedRule(token: string): UfwRule | null {
    if (!/^\d+$/.test(token)) return null;
    const ordered = this.getOrderedRules();
    const number = Number(token);
    return number >= 1 && number <= ordered.length ? ordered[number - 1] : null;
  }

  private ruleCommand(rule: UfwRule): string {
    const portMatch = /^(.+)\/(tcp|udp)$/.exec(rule.port);
    const dport = rule.port === 'Anywhere' ? 'any' : portMatch ? portMatch[1] : rule.port;
    const protocol = portMatch ? portMatch[2] : rule.proto ?? 'any';
    const sport = rule.fromPort || 'any';
    const src = rule.from === 'Anywhere' ? 'any' : rule.from;
    const dst = rule.to === 'Anywhere' ? 'any' : rule.to;
    const interfaceIn = rule.route ? rule.iface : rule.direction === 'in' ? rule.iface : '';
    const interfaceOut = rule.route ? rule.outIface ?? '' : rule.direction === 'out' ? rule.iface : '';
    const logtype = rule.log ?? '';
    const comment = rule.comment ? ` comment '${rule.comment}'` : '';
    let command = rule.action.toLowerCase();
    if (dst === 'any' && src === 'any' && sport === 'any' && interfaceIn === '' && interfaceOut === '' && dport !== 'any') {
      if (rule.direction === 'out') command += ' out';
      if (logtype) command += ` ${logtype}`;
      command += ` ${dport}`;
      if (protocol !== 'any') command += `/${protocol}`;
      return command + comment;
    }
    if (interfaceIn) command += ` in on ${interfaceIn}`;
    if (interfaceOut) command += ` out on ${interfaceOut}`;
    else if (rule.direction === 'out') command += ' out';
    if (logtype) command += ` ${logtype}`;
    for (const [word, location, port] of [['from', src, sport], ['to', dst, dport]] as const) {
      if (location === 'any' && port === 'any') continue;
      command += ` ${word} ${location}`;
      if (port !== 'any') command += ` port ${port}`;
    }
    if (!command.includes(' to ') && !command.includes(' from ') && interfaceIn === '' && interfaceOut === '') command += ' to any';
    if (protocol !== 'any') command += ` proto ${protocol}`;
    return command + comment;
  }

  private dispatch(args: string[]): string {
    if (args.length === 0) {
      return 'ERROR: not enough args';
    }

    const sub = args[0];

    switch (sub) {
      case 'enable':   return this.cmdEnable();
      case 'disable':  return this.cmdDisable();
      case 'status':   return this.cmdStatus(args.slice(1));
      case 'default':  return this.cmdDefault(args.slice(1));
      case 'allow':    return this.cmdAddRule('ALLOW', args.slice(1));
      case 'deny':     return this.cmdAddRule('DENY', args.slice(1));
      case 'reject':   return this.cmdAddRule('REJECT', args.slice(1));
      case 'limit':    return this.cmdAddRule('LIMIT', args.slice(1));
      case 'route':    return this.cmdRoute(args.slice(1));
      case 'delete':   return this.cmdDelete(args.slice(1));
      case 'insert':   return this.cmdInsert(args.slice(1));
      case 'prepend':  return this.cmdPrepend(args.slice(1));
      case 'reset':    return this.cmdReset();
      case 'reload':   return this.cmdReload();
      case 'logging':  return this.cmdLogging(args.slice(1));
      case 'app':      return this.cmdApp(args.slice(1));
      case 'show':     return this.cmdShow(args.slice(1));
      case 'version': case '--version': return 'ufw 0.36.1\nCopyright 2008-2021 Canonical Ltd.';
      case 'help': case '--help': return this.showUsage();
      default:
        throw new UfwInvalidCommand();
    }
  }

  // ═══════════════════════════════════════════════════════════════════
  // IPTABLES INTEGRATION — translating UFW rules into real iptables rules
  // ═══════════════════════════════════════════════════════════════════

  private policies(): UfwPolicies {
    const target = (policy: DefaultPolicy): UfwPolicyTarget =>
      (policy === 'allow' ? 'ACCEPT' : policy === 'reject' ? 'REJECT' : 'DROP');
    return { input: target(this.defaultIncoming), output: target(this.defaultOutgoing), forward: target(this.defaultRouted) };
  }

  private logLevel(): UfwLogLevel {
    return this.logging ? this.loggingLevel as UfwLogLevel : 'off';
  }

  private engines(): ReadonlyArray<readonly [LinuxIptablesManager, boolean]> {
    return [[this.iptables, false], [this.ip6tables, true]];
  }

  private setupIptablesChains(): void {
    for (const [ipt, v6] of this.engines()) this.startOn(ipt, v6);
    this.applyKernelSettings();
  }

  private applyKernelSettings(): void {
    if (!this.vfs) return;
    const file = /^IPT_SYSCTL=("?)([^"\n]*)\1$/m.exec(this.vfs.readFile('/etc/default/ufw') ?? '')?.[2] ?? '';
    if (file === '' || !this.vfs.readFile(file)) return;
    loadSysctlFile(this.vfs, file, { ignoreErrors: true, quiet: true });
  }

  private startOn(ipt: LinuxIptablesManager, v6: boolean): void {
    const policies = this.policies();
    if (ipt.hasChain('filter', chainFor(v6, 'ufw-before-logging-input'))) this.deleteChainsOn(ipt, v6);
    else ipt.executeRestore(scriptFor(v6, ufwPrimaryChains()), { noflush: true });
    ipt.executeRestore(scriptFor(v6, ufwPolicyChains(policies)), { noflush: true });
    const files = v6 ? ['/etc/ufw/before6.rules', '/etc/ufw/after6.rules'] : ['/etc/ufw/before.rules', '/etc/ufw/after.rules'];
    for (const path of files) {
      const content = this.vfs?.readFile(path);
      if (content) ipt.executeRestore(content, { noflush: true });
    }
    ipt.executeRestore(scriptFor(v6, ufwUserChains()), { noflush: true });
    this.loadUserRulesOn(ipt, v6);
    ipt.executeRestore(scriptFor(v6, ufwUserJumps()), { noflush: true });
    ipt.executeRestore(ufwBuiltinPolicies(policies), { noflush: true });
  }

  private loadUserRulesOn(ipt: LinuxIptablesManager, v6: boolean): void {
    for (const rule of this.rules) if (rule.v6 === v6) this.injectRuleToIptables(rule);
    for (const args of [...ufwLoggingRules(this.logLevel(), this.policies()), ...ufwRateLimitRules(this.logLevel())]) {
      ipt.execute(args.map((word) => chainFor(v6, word)));
    }
  }

  private deleteChainsOn(ipt: LinuxIptablesManager, v6: boolean): void {
    for (const chain of UFW_FLUSHED_CHAINS.map((name) => chainFor(v6, name))) {
      if (!ipt.hasChain('filter', chain)) continue;
      ipt.execute(['-F', chain]);
      ipt.execute(['-Z', chain]);
    }
    for (const chain of UFW_DELETED_CHAINS) ipt.execute(['-X', chainFor(v6, chain)]);
  }

  private teardownIptablesChains(): void {
    for (const [ipt, v6] of this.engines()) {
      this.deleteChainsOn(ipt, v6);
      for (const chain of ['INPUT', 'OUTPUT', 'FORWARD']) ipt.setPolicy('filter', chain, 'ACCEPT');
    }
  }

  private reloadIptablesChains(): void {
    this.teardownIptablesChains();
    this.setupIptablesChains();
  }

  /**
   * Translate a single UFW rule into iptables rule(s) and inject into iptables.
   */
  private injectRuleToIptables(ufwRule: UfwRule): void {
    const ipt = ufwRule.v6 ? this.ip6tables : this.iptables;
    const chain = chainFor(ufwRule.v6, ufwRule.route ? 'ufw-user-forward'
                : ufwRule.direction === 'out' ? 'ufw-user-output' : 'ufw-user-input');

    // Determine target
    let target: string;
    switch (ufwRule.action) {
      case 'ALLOW': target = 'ACCEPT'; break;
      case 'DENY': target = 'DROP'; break;
      case 'REJECT': target = 'REJECT'; break;
      case 'LIMIT': target = chainFor(ufwRule.v6, 'ufw-user-limit-accept'); break;
    }

    // Parse port spec
    const portMatch = ufwRule.port.match(/^(.+)\/(tcp|udp)$/);
    const portNum = portMatch ? portMatch[1] : (ufwRule.port !== 'Anywhere' && /^\d/.test(ufwRule.port) ? ufwRule.port : '');
    const proto = portMatch ? portMatch[2] : (ufwRule.proto ?? '');

    // For rules without specific protocol (e.g. port "53" → both tcp and udp)
    const protos = proto ? [proto] : (portNum || ufwRule.fromPort ? ['tcp', 'udp'] : ['']);

    for (const p of protos) {
      // For route rules, iface is the in-interface and outIface is the out-interface
      let inIf = '';
      let outIf = '';
      if (ufwRule.route) {
        inIf = ufwRule.iface || '';
        outIf = (ufwRule as any).outIface || '';
      } else {
        inIf = (ufwRule.iface && ufwRule.direction === 'in') ? ufwRule.iface : '';
        outIf = (ufwRule.iface && ufwRule.direction === 'out') ? ufwRule.iface : '';
      }

      const spec = {
        protocol: p || '',
        source: ufwRule.from !== 'Anywhere' ? ufwRule.from : '',
        destination: ufwRule.to !== 'Anywhere' ? ufwRule.to : '',
        inInterface: inIf,
        outInterface: outIf,
        dport: portNum,
        sport: ufwRule.fromPort ?? '',
      };
      const commented = (rule: ReturnType<typeof LinuxIptablesManager.createRule>) => {
        if (ufwRule.comment) {
          rule.matches.push({
            module: 'comment',
            options: new Map([['--comment', ufwRule.comment]]),
          });
        }
        return rule;
      };

      if (ufwRule.log) {
        const logChain = chain.replace('-user-', '-user-logging-');
        const verdict = ufwRule.action === 'ALLOW' ? 'ALLOW' : ufwRule.action === 'LIMIT' ? 'LIMIT' : 'BLOCK';
        const logging = LinuxIptablesManager.createRule({ ...spec, target: 'LOG', targetOptions: { '--log-prefix': `[UFW ${verdict}] ` } });
        if (ufwRule.log === 'log') logging.matches.push({ module: 'conntrack', options: new Map([['--ctstate', 'NEW']]) });
        logging.matches.push({
          module: 'limit', options: new Map([['--limit', '3/min'], ['--limit-burst', '10']]),
        });
        ipt.appendRule('filter', logChain, logging);
        ipt.appendRule('filter', logChain, LinuxIptablesManager.createRule({ ...spec, target: 'RETURN' }));
        ipt.appendRule('filter', chain, LinuxIptablesManager.createRule({ ...spec, target: logChain }));
      }

      if (ufwRule.action === 'LIMIT') {
        for (const rule of limitRules(spec, ufwRule.v6)) {
          ipt.appendRule('filter', chain, commented(rule));
        }
        continue;
      }

      const resets = target === 'REJECT' && p === 'tcp' ? { targetOptions: { '--reject-with': 'tcp-reset' } } : {};
      ipt.appendRule('filter', chain,
        commented(LinuxIptablesManager.createRule({ ...spec, target, ...resets })));
    }
  }

  private rebuildIptablesRules(): void {
    if (!this.enabled) return;
    for (const [ipt, v6] of this.engines()) {
      for (const chain of REFILLED_CHAINS.map((name) => chainFor(v6, name))) if (ipt.hasChain('filter', chain)) ipt.execute(['-F', chain]);
      this.loadUserRulesOn(ipt, v6);
    }
  }

  // ═══════════════════════════════════════════════════════════════════
  // Subcommands
  // ═══════════════════════════════════════════════════════════════════

  private cmdEnable(): string {
    if (!this.enabled) {
      this.enabled = true;
      this.setupIptablesChains();
    }
    this.syncToVfs();
    return 'Firewall is active and enabled on system startup';
  }

  private cmdDisable(): string {
    if (this.enabled) {
      this.teardownIptablesChains();
    }
    this.enabled = false;
    this.syncToVfs();
    return 'Firewall stopped and disabled on system startup';
  }

  private cmdReset(): string {
    const vfs = this.vfs;
    const extension = formatLocalTime('%Y%m%d_%H%M%S', simulationDate().getTime());
    const pristineOf = (path: string): string => `${UFW_SHARED_RULES_DIRECTORY}/${path.slice(path.lastIndexOf('/') + 1)}`;
    if (vfs !== null) {
      const missing = UFW_RULES_FILES.find((path) => !vfs.exists(pristineOf(path)));
      if (missing !== undefined) return `ERROR: Could not find '${pristineOf(missing)}'. Aborting`;
      const taken = UFW_RULES_FILES.find((path) => vfs.exists(`${path}.${extension}`));
      if (taken !== undefined) return `ERROR: '${taken}.${extension}' already exists. Aborting`;
    }
    if (this.enabled) this.teardownIptablesChains();
    this.enabled = false;
    this.rules = [];
    if (vfs === null) return '';
    let report = '';
    for (const path of UFW_RULES_FILES) {
      report += `Backing up '${path.slice(path.lastIndexOf('/') + 1)}' to '${path}.${extension}'\n`;
      vfs.rename(path, `${path}.${extension}`);
    }
    for (const path of UFW_RULES_FILES) {
      const mode = vfs.resolveInode(`${path}.${extension}`)?.permissions ?? 0o640;
      vfs.createFileAt(path, vfs.readFile(pristineOf(path)) ?? '', mode, 0, 0);
      if (mode & 0o002) report += `WARN: '${path}' is world writable`;
      else if (mode & 0o004) report += `WARN: '${path}' is world readable`;
    }
    this.syncConfToVfs();
    return report;
  }

  private ruleWriteMessage(outcome: RuleWriteOutcome, v6: boolean): string {
    const wroteFile = outcome === 'added' || outcome === 'updated'
      || outcome === 'inserted' || outcome === 'deleted';
    const base = wroteFile && !this.enabled
      ? 'Rules updated'
      : LIVE_RULE_MESSAGE[outcome];
    return v6 ? `${base} (v6)` : base;
  }

  private ruleWriteResult(outcome: RuleWriteOutcome, addsV6: boolean): string {
    return addsV6
      ? `${this.ruleWriteMessage(outcome, false)}\n${this.ruleWriteMessage(outcome, true)}`
      : this.ruleWriteMessage(outcome, false);
  }

  private cmdReload(): string {
    this.reconcileFromBoot();
    if (!this.enabled) return 'Firewall not enabled (skipping reload)';
    this.applyKernelSettings();
    this.syncToVfs();
    return 'Firewall reloaded';
  }

  /**
   * Re-read configuration from the VFS: /etc/ufw/ufw.conf (ENABLED=/
   * LOGLEVEL=) and, per PRD-Iptables-UFW.md Phase 6 (objectif B.3),
   * /etc/ufw/user.rules and user6.rules — a hand-edited rule file now has
   * an observable effect on the next reload/boot, instead of being a
   * write-only artifact.
   */
  private loadFromVfs(): void {
    if (!this.vfs) return;

    const ufwConf = this.vfs.readFile('/etc/ufw/ufw.conf');
    if (ufwConf) {
      // Parse ENABLED=yes/no
      const enabledMatch = ufwConf.match(/ENABLED\s*=\s*(yes|no)/);
      if (enabledMatch) {
        this.enabled = enabledMatch[1] === 'yes';
      }

      // Parse LOGLEVEL=off|low|medium|high|full
      const logMatch = ufwConf.match(/LOGLEVEL\s*=\s*(\w+)/);
      if (logMatch) {
        const level = logMatch[1];
        if (level === 'off') {
          this.logging = false;
        } else if (['low', 'medium', 'high', 'full'].includes(level)) {
          this.logging = true;
          this.loggingLevel = level;
        }
      }
    }

    const defaults = this.vfs.readFile('/etc/default/ufw') ?? '';
    const policyOf = (key: string): DefaultPolicy | null => {
      const value = new RegExp(`^${key}="?(ACCEPT|DROP|REJECT)"?$`, 'm').exec(defaults)?.[1];
      return value === 'ACCEPT' ? 'allow' : value === 'REJECT' ? 'reject' : value === 'DROP' ? 'deny' : null;
    };
    this.defaultIncoming = policyOf('DEFAULT_INPUT_POLICY') ?? this.defaultIncoming;
    this.defaultOutgoing = policyOf('DEFAULT_OUTPUT_POLICY') ?? this.defaultOutgoing;
    this.defaultRouted = policyOf('DEFAULT_FORWARD_POLICY') ?? this.defaultRouted;

    const v4Content = this.vfs.readFile('/etc/ufw/user.rules');
    const v6Content = this.vfs.readFile('/etc/ufw/user6.rules');
    if (v4Content !== null || v6Content !== null) {
      const v4Rules = v4Content !== null ? this.parseUfwRulesFile(v4Content, false) : this.rules.filter(r => !r.v6);
      const v6Rules = v6Content !== null ? this.parseUfwRulesFile(v6Content, true) : this.rules.filter(r => r.v6);
      this.rules = [...v4Rules, ...v6Rules];
    }
  }

  /**
   * Parse a `user.rules`/`user6.rules`-format file (the same `-A <chain>
   * ...` lines `generateIptablesRules` writes) back into `UfwRule`s.
   * Chain names are matched by suffix (`-user-input/output/forward`)
   * regardless of the `ufw`/`ufw6` prefix, since the v6 file legitimately
   * uses `ufw6-*` (matching real ufw) while the live engines don't need
   * the distinction (they're already two separate engine instances).
   *
   * Simplification: a protocol-less rule (e.g. `ufw allow 53`) is written
   * as two lines (`-p tcp --dport 53` and `-p udp --dport 53`) and is read
   * back as two separate rules with explicit protocols rather than being
   * merged into one. Functionally equivalent (the same traffic is
   * accepted/dropped either way) — only `ufw status`'s display would show
   * two lines instead of one after a round trip through hand-edited files.
   */
  private parseUfwRulesFile(content: string, v6: boolean): UfwRule[] {
    const rules: UfwRule[] = [];
    const logKinds = new Map<string, 'log' | 'log-all'>();
    const criteriaOf = (tokens: string[]): string => {
      const end = tokens.findIndex((t, k) => t === '-j' || (t === '-m' && (tokens[k + 1] === 'conntrack' || tokens[k + 1] === 'limit')));
      return tokens.slice(1, end < 0 ? tokens.length : end).join(' ');
    };
    for (const raw of content.split('\n')) {
      const tokens = raw.trim().split(/\s+/);
      if (tokens[0] !== '-A' || !/-user-logging-(input|output|forward)$/.test(tokens[1] ?? '') || !raw.includes('-j LOG')) continue;
      logKinds.set(criteriaOf(tokens.slice(1)), raw.includes('--ctstate NEW') ? 'log' : 'log-all');
    }

    for (const raw of content.split('\n')) {
      const line = raw.trim();
      if (!line.startsWith('-A ')) continue;
      const tokens = line.slice(3).split(/\s+/);
      const chainMatch = tokens[0]?.match(/-user-(input|output|forward)$/);
      if (!chainMatch) continue;
      const chainKind = chainMatch[1];

      let proto = '';
      let dport = '';
      let sport = '';
      let source = '';
      let destination = '';
      let iface = '';
      let outIface = '';
      let target = '';
      let comment = '';

      for (let i = 1; i < tokens.length; i++) {
        const tok = tokens[i];
        if (tok === '-p') proto = tokens[++i] ?? '';
        else if (tok === '--dport') dport = tokens[++i] ?? '';
        else if (tok === '--sport') sport = tokens[++i] ?? '';
        else if (tok === '-s') source = tokens[++i] ?? '';
        else if (tok === '-d') destination = tokens[++i] ?? '';
        else if (tok === '-i') iface = tokens[++i] ?? '';
        else if (tok === '-o') outIface = tokens[++i] ?? '';
        else if (tok === '-j') target = tokens[++i] ?? '';
        else if (tok === '-m' && tokens[i + 1] === 'comment') {
          i += 2;
          if (tokens[i] === '--comment') {
            comment = tokens.slice(i + 1).join(' ').replace(/^'|'$/g, '');
            break;
          }
        }
      }
      if (!target) continue;

      const action: Action | null =
        target === 'ACCEPT' ? 'ALLOW'
        : target === 'DROP' ? 'DENY'
        : target === 'REJECT' ? 'REJECT'
        : target.endsWith('-user-limit-accept') ? 'LIMIT'
        : null;
      if (!action) continue;

      const direction: RuleDirection = chainKind === 'output' ? 'out' : 'in';
      const route = chainKind === 'forward';
      const port = dport ? (proto ? `${dport}/${proto}` : dport) : 'Anywhere';
      const portless = !dport && proto ? { proto } : {};

      const rule: UfwRule = {
        action, direction, port,
        from: source || 'Anywhere',
        to: destination || 'Anywhere',
        iface: route ? iface : (direction === 'out' ? outIface : iface),
        v6, comment, route,
        ...(sport ? { fromPort: sport } : {}), ...portless,
        ...(logKinds.has(criteriaOf(tokens)) ? { log: logKinds.get(criteriaOf(tokens)) } : {}),
      };
      if (route) (rule as unknown as { outIface: string }).outIface = outIface;
      rules.push(rule);
    }

    return rules;
  }

  /**
   * Reconcile live firewall state with the persisted VFS — called when the
   * `ufw` systemd unit starts (a real `systemctl start ufw`, or the
   * boot-time activation of enabled units) and by `ufw reload`. Mirrors
   * real `/lib/ufw/ufw-init start`: starting the unit doesn't blindly turn
   * the firewall on or off, it defers to `ENABLED=yes/no` already on disk —
   * and, per Phase 6, to the rule set in `user.rules`/`user6.rules` too, so
   * a hand-edited file takes effect even when the enabled/disabled state
   * itself didn't change.
   *
   * Deliberately not mirrored for the `stop` lifecycle event: a generic
   * reboot cycle stops every active unit before restarting the enabled
   * ones, so treating `stop` as "the administrator ran `ufw disable`"
   * would persist `ENABLED=no` for the split second before the unit
   * restarts — corrupting the very state this method exists to restore.
   * Real `ufw.service` has no meaningful `ExecStop` for the same reason:
   * stopping the oneshot activation script doesn't flush currently-loaded
   * rules.
   */
  reconcileFromBoot(): void {
    this.loadFromVfs();
    // Decide setup-from-scratch vs. rebuild-in-place by whether the
    // ufw-user-input chain actually still exists in the live engine —
    // not by whether ufw's own `enabled` flag just flipped. These used to
    // be the same signal because nothing ever flushed the live engine
    // independently of ufw; now that `reboot` really does wipe it
    // (LinuxIptablesManager.resetAll(), PRD-Iptables-UFW.md Phase 7 item
    // B.6), a reboot with ufw already enabled needs the *setup* path
    // (recreate chains + jumps) even though `this.enabled` never
    // transitioned — rebuildIptablesRules() only flushes/re-injects rules
    // into chains it assumes already exist.
    const chainsExist = this.iptables.hasChain('filter', 'ufw-user-input');
    if (this.enabled) {
      if (!chainsExist) this.setupIptablesChains();
      else this.rebuildIptablesRules();
    } else if (chainsExist) {
      this.teardownIptablesChains();
    }
  }

  private cmdStatus(args: string[]): string {
    if (!this.enabled) {
      return 'Status: inactive';
    }

    const verbose = args[0] === 'verbose';
    const numbered = args[0] === 'numbered';

    const lines: string[] = ['Status: active'];

    if (verbose) {
      lines.push(`Logging: ${this.logging ? `on (${this.loggingLevel})` : 'off'}`);
      lines.push(`Default: ${this.defaultIncoming} (incoming), ${this.defaultOutgoing} (outgoing), ${this.forwarding() ? this.defaultRouted : 'disabled'} (routed)`);
      lines.push(`New profiles: ${this.defaultApplication}`);
    }

    if (this.rules.length === 0) {
      return lines.join('\n');
    }

    const orderedRules = this.getOrderedRules();
    const toRow = (rule: UfwRule, idx: number): StatusRow => {
      const outIface = (rule as UfwRule & { outIface?: string }).outIface ?? '';
      const v6Tag = rule.v6 ? ' (v6)' : '';
      const protoSuffix = rule.proto && !rule.fromPort ? `/${rule.proto}` : '';
      const destPart = rule.port === 'Anywhere'
        ? `${rule.to}${protoSuffix}`
        : (rule.to !== 'Anywhere' ? `${rule.to} ${rule.port}` : rule.port);
      const sourceProto = rule.fromPort ? (rule.proto ?? rule.port.match(/\/(tcp|udp)$/)?.[1] ?? '') : '';
      const sourcePart = rule.fromPort
        ? `${rule.from !== 'Anywhere' ? `${rule.from} ` : ''}${rule.fromPort}${sourceProto ? `/${sourceProto}` : ''}`
        : rule.from;
      const toInterface = rule.route ? outIface : (rule.direction === 'out' ? '' : rule.iface);
      const fromInterface = rule.route ? rule.iface : (rule.direction === 'out' ? rule.iface : '');
      const directionWord = rule.route ? 'FWD' : (rule.direction === 'out' ? 'OUT' : 'IN');
      const showDirection = rule.route || rule.direction === 'out' || verbose || numbered;
      return {
        group: rule.route ? 2 : (rule.direction === 'out' ? 1 : 0),
        num: numbered ? `[${String(idx + 1).padStart(2)}] ` : '',
        to: `${destPart}${v6Tag}${toInterface ? ` on ${toInterface}` : ''}`,
        action: showDirection ? `${rule.action} ${directionWord}` : rule.action,
        from: `${sourcePart}${v6Tag}${fromInterface ? ` on ${fromInterface}` : ''}`,
        comment: `${attributes(rule, numbered)}${rule.comment ? ` # ${rule.comment}` : ''}`,
      };
    };
    const rows = orderedRules.map(toRow);
    if (!numbered) rows.sort((x, y) => x.group - y.group);

    const columns: Array<TableColumn<StatusRow>> = [
      { header: '', width: numbered ? 5 : 0, value: (row) => row.num },
      { header: 'To', width: 27, value: (row) => row.to },
      { header: 'Action', width: 12, value: (row) => row.action },
      { header: 'From', width: 26, value: (row) => row.from },
      { header: '', width: 0, value: (row) => row.comment },
    ];
    const table = renderTable(rows, columns, UFW_STATUS_TABLE);
    lines.push('', table[0].trimEnd(), table[1].trimEnd());
    rows.forEach((row, i) => {
      if (!numbered && i > 0 && rows[i - 1].group !== row.group) lines.push('');
      lines.push(table[i + 2]);
    });

    return lines.join('\n');
  }

  private forwarding(): boolean {
    const on = (path: string): boolean => (this.vfs?.readFile(path) ?? '').includes('1');
    if (on('/proc/sys/net/ipv4/ip_forward')) return true;
    const ipv6 = /^IPV6=yes$/m.test(this.vfs?.readFile('/etc/default/ufw') ?? '') && (this.vfs?.exists('/proc/sys/net/ipv6') ?? false);
    return ipv6 && (on('/proc/sys/net/ipv6/conf/default/forwarding') || on('/proc/sys/net/ipv6/conf/all/forwarding'));
  }

  private cmdDefault(args: string[]): string {
    const policy = args[0]?.toLowerCase();
    const typed = args[1]?.toLowerCase() ?? 'incoming';
    if (policy !== 'allow' && policy !== 'deny' && policy !== 'reject') throw new UfwInvalidCommand();
    if (!['incoming', 'input', 'outgoing', 'output', 'routed', 'forward'].includes(typed)) throw new UfwInvalidCommand();
    const direction = typed.startsWith('in') ? 'incoming' : typed.startsWith('out') ? 'outgoing' : 'routed';
    if (direction === 'incoming') this.defaultIncoming = policy;
    else if (direction === 'outgoing') this.defaultOutgoing = policy;
    else this.defaultRouted = policy;
    if (this.enabled) this.reloadIptablesChains();
    this.syncToVfs();
    return `Default ${direction} policy changed to '${policy}'\n(be sure to update your rules accordingly)`;
  }

  // ─── Add rule (allow/deny/reject/limit) ──────────────────────────

  private cmdAddRule(action: Action, args: string[]): string {
    if (args.length === 0) return 'ERROR: wrong number of arguments';

    const parsed = this.parseRuleArgs(action, args);
    if (typeof parsed === 'string') return parsed; // Error message

    const addsV6 = this.ruleGetsV6(parsed);

    const sameTarget = (r: UfwRule, v6: boolean): boolean =>
      r.v6 === v6 && r.port === parsed.port && r.from === parsed.from
      && (r.fromPort ?? '') === (parsed.fromPort ?? '') && (r.proto ?? '') === (parsed.proto ?? '')
      && r.to === parsed.to && r.direction === parsed.direction
      && r.iface === parsed.iface && r.route === parsed.route;

    const existing = this.rules.find(r => sameTarget(r, false));
    if (existing && existing.action === parsed.action && existing.log === parsed.log) {
      return this.ruleWriteResult('skipped-existing', addsV6);
    }
    if (existing) {
      for (const v6 of addsV6 ? [false, true] : [false]) {
        const at = this.rules.findIndex(r => sameTarget(r, v6));
        if (at >= 0) this.rules[at] = { ...parsed, v6 };
      }
      this.rebuildIptablesRules();
      this.syncToVfs();
      return this.ruleWriteResult('updated', addsV6);
    }

    this.rules.push({ ...parsed, v6: false });
    if (addsV6) this.rules.push({ ...parsed, v6: true });

    this.rebuildIptablesRules();
    this.syncToVfs();
    return this.ruleWriteResult('added', addsV6);
  }

  private ruleGetsV6(rule: UfwRule): boolean {
    // IPv6 duplicate is added only when from and to are not IPv4-specific
    const isIpv4 = (addr: string) => /^\d+\.\d+\.\d+\.\d+/.test(addr);
    return !isIpv4(rule.from) && !isIpv4(rule.to);
  }

  private validatePort(portStr: string): string | null {
    // portStr can be: "22", "22/tcp", "6000:6007/tcp", "6000:6007/udp"
    const match = portStr.match(/^(\d+)(?::(\d+))?(\/(?:tcp|udp))?$/);
    if (!match) return `ERROR: Invalid port '${portStr}'`;

    const p1 = parseInt(match[1]);
    const p2 = match[2] ? parseInt(match[2]) : null;

    if (p1 < 1 || p1 > 65535) return `ERROR: Invalid port '${portStr}'`;
    if (p2 !== null) {
      if (p2 < 1 || p2 > 65535) return `ERROR: Invalid port '${portStr}'`;
      if (p1 >= p2) return `ERROR: Invalid port range '${portStr}'`;
    }
    return null; // valid
  }

  private static validAddress(addr: string): boolean {
    const [host, mask, ...extra] = addr.split('/');
    if (extra.length > 0 || host === undefined || host === '') return false;
    const isV4 = IPAddress.isValid(host);
    let isV6 = false;
    if (!isV4) {
      try { new IPv6Address(host); isV6 = true; } catch { isV6 = false; }
    }
    if (!isV4 && !isV6) return false;
    if (mask === undefined) return true;
    if (/^\d+$/.test(mask)) {
      const bits = Number(mask);
      return bits >= 0 && bits <= (isV6 ? 128 : 32);
    }
    return !isV6 && IPAddress.isValid(mask);
  }

  private parseRuleArgs(action: Action, given: string[]): UfwRule | string {
    const commentAt = given.indexOf('comment');
    if (commentAt < 0) return this.parseUncommentedRule(action, given);
    const comment = given[commentAt + 1];
    if (comment === undefined) return "ERROR: Option 'comment' missing required argument";
    if (comment.includes("'")) return 'ERROR: Invalid syntax';
    const rule = this.parseUncommentedRule(action, [...given.slice(0, commentAt), ...given.slice(commentAt + 2)]);
    if (typeof rule !== 'string') rule.comment = comment;
    return rule;
  }

  private parseUncommentedRule(action: Action, args: string[]): UfwRule | string {
    let i = 0;

    let direction: RuleDirection = 'in';
    let narrowed = false;
    let iface = '';
    let log: 'log' | 'log-all' | undefined;
    let directionSeen = false;
    let ifaceSeen = false;
    for (; i < args.length; ) {
      const word = args[i];
      if ((word === 'in' || word === 'out') && !directionSeen) {
        direction = word;
        directionSeen = true;
        narrowed = true;
        i++;
      } else if (word === 'log' || word === 'log-all') {
        log = word;
        i++;
      } else if (word === 'on' && !ifaceSeen) {
        i++;
        if (i >= args.length) return 'ERROR: missing interface name';
        iface = args[i];
        ifaceSeen = true;
        narrowed = true;
        i++;
      } else {
        break;
      }
    }
    const rest = args.slice(i);
    const rule = this.parseRuleTarget(action, direction, iface, narrowed || log !== undefined, rest);
    if (typeof rule !== 'string' && log !== undefined) rule.log = log;
    return rule;
  }

  private parseRuleTarget(
    action: Action, direction: RuleDirection, iface: string, narrowed: boolean, args: string[],
  ): UfwRule | string {
    let i = 0;

    if (i >= args.length) {
      if (!narrowed) return 'ERROR: wrong number of arguments';
      return { action, direction, port: 'Anywhere', from: 'Anywhere', to: 'Anywhere', iface, v6: false, comment: '', route: false };
    }
    const first = args[i];
    const remaining = args.slice(i);

    // ufw allow [in|out] [on <iface>] from <ip> [to <dest> [port <port> [proto <proto>]]]
    if (first === 'from' || first === 'to' || first === 'proto') {
      return this.parseFromRule(action, direction, iface, remaining);
    }

    // ufw allow [in|out] [on <iface>] <service_name>
    const service = SERVICE_PORTS[first];
    if (service) {
      const portStr = service.proto ? `${service.port}/${service.proto}` : service.port;
      return { action, direction, port: portStr, from: 'Anywhere', to: 'Anywhere', iface, v6: false, comment: '', route: false };
    }

    // ufw allow [in|out] [on <iface>] <app_profile_name>
    const profile = this.readAppProfilesFromVfs()[remaining.join(' ')];
    if (profile) {
      return { action, direction, port: profile.ports, from: 'Anywhere', to: 'Anywhere', iface, v6: false, comment: '', route: false };
    }

    // ufw allow [in|out] [on <iface>] <port>[/<proto>]
    // ufw allow [in|out] [on <iface>] <port1>:<port2>/<proto>
    if (/^\d+/.test(first)) {
      const err = this.validatePort(first);
      if (err) return err;
      return { action, direction, port: first, from: 'Anywhere', to: 'Anywhere', iface, v6: false, comment: '', route: false };
    }

    return 'ERROR: invalid rule syntax';
  }

  private parseFromRule(action: Action, direction: RuleDirection, iface: string, args: string[]): UfwRule | string {
    let from = 'Anywhere';
    let to = 'Anywhere';
    let fromPort = '';
    let port = '';
    let proto = '';

    let i = 0;
    while (i < args.length) {
      const word = args[i];
      if (word === 'proto') {
        if (i + 1 >= args.length) return 'ERROR: missing protocol';
        proto = args[i + 1];
        i += 2;
      } else if (word === 'from' || word === 'to') {
        const label = word === 'from' ? 'source' : 'destination';
        if (i + 1 >= args.length) return `ERROR: missing ${label} address`;
        const given = args[i + 1];
        if (given !== 'any' && !LinuxFirewallManager.validAddress(given)) {
          return word === 'from' ? 'ERROR: Bad source address' : 'ERROR: Bad destination address';
        }
        const resolved = given === 'any' ? 'Anywhere' : given;
        i += 2;
        let boundPort = '';
        if (args[i] === 'port') {
          if (i + 1 >= args.length) return 'ERROR: missing port number';
          boundPort = args[i + 1];
          i += 2;
        }
        if (word === 'from') { from = resolved; fromPort = boundPort; } else { to = resolved; port = boundPort; }
      } else {
        return 'ERROR: invalid rule syntax';
      }
    }

    for (const bound of [port, fromPort]) {
      if (bound === '') continue;
      const err = this.validatePort(proto && bound.match(/^\d/) ? `${bound}/${proto}` : bound);
      if (err) return err;
    }

    const portStr = port ? (proto ? `${port}/${proto}` : port) : 'Anywhere';
    return {
      action, direction, port: portStr, from, to, iface, v6: false, comment: '', route: false,
      ...(fromPort ? { fromPort } : {}), ...(proto && !port ? { proto } : {}),
    };
  }

  private getOrderedRules(): UfwRule[] {
    const v4Rules = this.rules.filter(r => !r.v6);
    const v6Rules = this.rules.filter(r => r.v6);
    return [...v4Rules, ...v6Rules];
  }

  // ─── Route rule (FORWARD chain) ──────────────────────────────────

  /**
   * Handle `ufw route allow|deny|reject [in on <iface>] [out on <iface>] ...`
   * Route rules map to the FORWARD chain for filtering forwarded packets.
   */
  private cmdRoute(args: string[]): string {
    if (args.length < 2) return 'ERROR: wrong number of arguments';

    const action = args[0].toUpperCase() as Action;
    if (!['ALLOW', 'DENY', 'REJECT', 'LIMIT'].includes(action)) {
      return 'ERROR: invalid action';
    }

    // Parse: ufw route allow in on eth0 out on eth1 from <src> to <dest> port <port> proto <proto>
    let inIface = '';
    let outIface = '';
    let i = 1;

    // Parse direction/interface pairs
    while (i < args.length) {
      if (args[i] === 'in' && args[i + 1] === 'on' && args[i + 2]) {
        inIface = args[i + 2];
        i += 3;
      } else if (args[i] === 'out' && args[i + 1] === 'on' && args[i + 2]) {
        outIface = args[i + 2];
        i += 3;
      } else {
        break;
      }
    }

    // Parse the rest (from/to/port/proto or port spec)
    const remaining = args.slice(i);
    let from = 'Anywhere';
    let to = 'Anywhere';
    let port = '';
    let proto = '';
    let comment = '';

    if (remaining.length > 0 && remaining[0] === 'from') {
      // Parse from/to/port/proto syntax
      let j = 0;
      if (remaining[j] === 'from') {
        j++;
        from = remaining[j] === 'any' ? 'Anywhere' : remaining[j] || 'Anywhere';
        j++;
      }
      if (j < remaining.length && remaining[j] === 'to') {
        j++;
        to = remaining[j] === 'any' ? 'Anywhere' : remaining[j] || 'Anywhere';
        j++;
      }
      if (j < remaining.length && remaining[j] === 'port') {
        j++;
        port = remaining[j] || '';
        j++;
      }
      if (j < remaining.length && remaining[j] === 'proto') {
        j++;
        proto = remaining[j] || '';
        j++;
      }
      if (j < remaining.length && remaining[j] === 'comment') {
        j++;
        comment = remaining.slice(j).join(' ');
      }
    } else if (remaining.length > 0 && /^\d/.test(remaining[0])) {
      // Port specification
      port = remaining[0];
      const portMatch = port.match(/^(.+)\/(tcp|udp)$/);
      if (portMatch) {
        proto = portMatch[2];
        port = portMatch[1];
      }
    }

    const portStr = port
      ? (proto ? `${port}/${proto}` : port)
      : 'Anywhere';

    // Validate port if specified
    if (port) {
      const fullPort = proto ? `${port}/${proto}` : port;
      const err = this.validatePort(fullPort.match(/^\d/) ? fullPort : port);
      if (err) return err;
    }

    const rule: UfwRule = {
      action,
      direction: 'in', // Route rules show as "in" in status
      port: portStr,
      from,
      to,
      iface: inIface,  // inbound interface
      v6: false,
      comment,
      route: true,
    };

    // Store outIface in the iface field if only out is specified
    // For display and iptables injection we need both
    (rule as any).outIface = outIface;

    // Check for duplicates
    const dup = this.rules.find(r =>
      !r.v6 && r.route && r.action === rule.action && r.port === rule.port &&
      r.from === rule.from && r.to === rule.to && r.iface === inIface &&
      (r as any).outIface === outIface
    );
    const addsV6 = this.ruleGetsV6(rule);
    if (dup) return this.ruleWriteResult('skipped-existing', addsV6);

    this.rules.push({ ...rule, v6: false });
    if (addsV6) {
      this.rules.push({ ...rule, v6: true });
    }

    this.rebuildIptablesRules();
    this.syncToVfs();
    return this.ruleWriteResult('added', addsV6);
  }

  // ─── Delete rule ─────────────────────────────────────────────────

  private cmdDelete(args: string[]): string {
    if (args.length === 0) return 'ERROR: wrong number of arguments';

    if (/^\d+$/.test(args[0]) && args.length === 1) {
      const target = this.numberedRule(args[0]);
      if (target === null) return `ERROR: Could not find rule '${Number(args[0])}'`;
      this.rules = this.rules.filter(r => r !== target);
      this.rebuildIptablesRules();
      this.syncToVfs();
      return this.ruleWriteMessage('deleted', target.v6);
    }

    // ufw delete allow|deny|reject <port>
    const action = args[0].toUpperCase() as Action;
    if (['ALLOW', 'DENY', 'REJECT', 'LIMIT'].includes(action)) {
      const ruleArgs = args.slice(1);
      const parsed = this.parseRuleArgs(action, ruleArgs);
      if (typeof parsed === 'string') return parsed;

      const matches = (r: UfwRule): boolean =>
        r.action === parsed.action && r.port === parsed.port &&
        r.from === parsed.from && (r.fromPort ?? '') === (parsed.fromPort ?? '') && (r.proto ?? '') === (parsed.proto ?? '') &&
        r.direction === parsed.direction && r.iface === parsed.iface;
      const versions = this.ruleGetsV6(parsed) ? [false, true] : [false];
      const found = versions.map((v6) => this.rules.some((r) => r.v6 === v6 && matches(r)));
      this.rules = this.rules.filter((r) => !(versions.includes(r.v6) && matches(r)));
      if (found.some(Boolean)) {
        this.rebuildIptablesRules();
        this.syncToVfs();
      }
      return versions.map((v6, index) => this.ruleWriteMessage(found[index] ? 'deleted' : 'absent', v6)).join('\n');
    }

    return 'ERROR: invalid delete syntax';
  }

  // ─── Insert rule ─────────────────────────────────────────────────

  private cmdInsert(args: string[]): string {
    if (args.length < 3) return 'ERROR: wrong number of arguments';

    const pos = parseInt(args[0]);
    if (isNaN(pos) || pos < 1) {
      return `ERROR: Invalid position '${args[0]}'`;
    }

    const action = args[1].toUpperCase() as Action;
    if (!['ALLOW', 'DENY', 'REJECT', 'LIMIT'].includes(action)) {
      return 'ERROR: invalid action';
    }

    const ruleArgs = args.slice(2);
    const parsed = this.parseRuleArgs(action, ruleArgs);
    if (typeof parsed === 'string') return parsed;

    // Count v4 rules for position
    const v4Rules: number[] = [];
    this.rules.forEach((r, idx) => {
      if (!r.v6) v4Rules.push(idx);
    });

    if (pos > v4Rules.length + 1) {
      return `ERROR: Invalid position '${pos}'`;
    }

    // Find the actual index in the array
    const insertIdx = pos <= v4Rules.length ? v4Rules[pos - 1] : this.rules.length;

    const addsV6 = this.ruleGetsV6(parsed);
    this.rules.splice(insertIdx, 0, { ...parsed, v6: false });
    if (addsV6) {
      this.rules.splice(insertIdx + 1, 0, { ...parsed, v6: true });
    }

    this.rebuildIptablesRules();
    this.syncToVfs();
    return this.ruleWriteResult('inserted', addsV6);
  }

  // ─── Prepend rule ───────────────────────────────────────────────

  private cmdPrepend(args: string[]): string {
    if (args.length < 2) return 'ERROR: wrong number of arguments';

    const action = args[0].toUpperCase() as Action;
    if (!['ALLOW', 'DENY', 'REJECT', 'LIMIT'].includes(action)) {
      return 'ERROR: invalid action';
    }

    const ruleArgs = args.slice(1);
    const parsed = this.parseRuleArgs(action, ruleArgs);
    if (typeof parsed === 'string') return parsed;

    const addsV6 = this.ruleGetsV6(parsed);
    this.rules.unshift({ ...parsed, v6: false });
    if (addsV6) {
      this.rules.splice(1, 0, { ...parsed, v6: true });
    }

    this.rebuildIptablesRules();
    this.syncToVfs();
    return this.ruleWriteResult('inserted', addsV6);
  }

  // ─── Logging ─────────────────────────────────────────────────────

  private cmdLogging(args: string[]): string {
    if (args.length === 0) return 'ERROR: wrong number of arguments';
    const level = args[0];
    if (!['off', 'low', 'medium', 'high', 'full', 'on'].includes(level)) return `ERROR: Invalid log level '${level}'`;
    const next = level === 'on' ? (this.logging ? this.loggingLevel : 'low') : level;
    this.logging = next !== 'off';
    if (next !== 'off') this.loggingLevel = next;
    this.rebuildIptablesRules();
    this.syncToVfs();
    return next === 'off' ? 'Logging disabled' : 'Logging enabled';
  }

  // ─── App profiles ────────────────────────────────────────────────

  /**
   * Read all application profiles from /etc/ufw/applications.d/*, exactly
   * like real `ufw` scans that directory — one file may declare several
   * `[Profile Name]` blocks (INI-style: title=/description=/ports=).
   * Returns an empty map without a VFS (nowhere to read from).
   */
  private readAppProfilesFromVfs(): Record<string, AppProfile> {
    const profiles: Record<string, AppProfile> = {};
    if (!this.vfs) return profiles;
    const entries = this.vfs.listDirectory('/etc/ufw/applications.d');
    if (!entries) return profiles;

    for (const entry of entries) {
      const content = this.vfs.readFile(`/etc/ufw/applications.d/${entry.name}`);
      if (!content) continue;
      for (const block of content.split(/\n(?=\[)/)) {
        const nameMatch = block.match(/^\[(.+?)\]/);
        if (!nameMatch) continue;
        const titleMatch = block.match(/^title\s*=\s*(.*)$/m);
        const descMatch = block.match(/^description\s*=\s*(.*)$/m);
        const portsMatch = block.match(/^ports\s*=\s*(.*)$/m);
        profiles[nameMatch[1]] = {
          title: titleMatch ? titleMatch[1].trim() : nameMatch[1],
          description: descMatch ? descMatch[1].trim() : '',
          ports: portsMatch ? portsMatch[1].trim() : '',
        };
      }
    }
    return profiles;
  }

  private cmdApp(args: string[]): string {
    if (args.length === 0) return 'ERROR: wrong number of arguments';

    const profiles = this.readAppProfilesFromVfs();

    if (args[0] === 'list') {
      const names = Object.keys(profiles);
      return 'Available applications:\n' + names.map(n => `  ${n}`).join('\n');
    }

    if (args[0] === 'info') {
      const name = args.slice(1).join(' ');
      const profile = profiles[name];
      if (!profile) {
        return `ERROR: Could not find profile '${name}'`;
      }
      return [
        `Profile: ${name}`,
        `Title: ${profile.title}`,
        `Description: ${profile.description}`,
        '',
        `Ports:`,
        `  ${profile.ports}`,
      ].join('\n');
    }

    if (args[0] === 'default') {
      const policy = args[1];
      if (policy !== 'allow' && policy !== 'deny' && policy !== 'reject' && policy !== 'skip') {
        return this.invalidSyntax();
      }
      this.defaultApplication = policy;
      this.syncToVfs();
      return `Default application policy changed to '${policy}'`;
    }

    if (args[0] === 'update') {
      const name = args.slice(1).join(' ');
      if (!profiles[name]) return `ERROR: Could not find profile '${name}'`;
      if (!this.enabled) return '';
      return `Rules updated for profile '${name}'\nFirewall reloaded`;
    }

    return this.invalidSyntax();
  }

  // ─── Show subcommands ───────────────────────────────────────────

  private cmdShow(args: string[]): string {
    if (args.length === 0) return this.invalidSyntax();

    switch (args[0]) {
      case 'raw':          return this.cmdShowRaw();
      case 'builtins':     return this.cmdShowChains('builtins', BUILTIN_CHAINS);
      case 'before-rules': return this.cmdShowChains('before', BEFORE_CHAINS);
      case 'user-rules':   return this.cmdShowChains('user', USER_CHAINS);
      case 'after-rules':  return this.cmdShowChains('after', AFTER_CHAINS);
      case 'logging-rules': return this.cmdShowChains('logging', LOGGING_CHAINS);
      case 'added':        return this.cmdShowAdded();
      case 'listening':    return this.cmdShowListening();
      default:
        return this.invalidSyntax();
    }
  }

  private static readonly RAW_FORMAT: ListFormat =
    { verbose: true, numeric: true, lineNumbers: false, exact: true };

  private cmdShowRaw(): string {
    const parts: string[] = ['IPV4 (raw):'];
    for (const table of RAW_TABLES) {
      const body = this.iptables.listTable(table, LinuxFirewallManager.RAW_FORMAT);
      if (body) parts.push(body);
    }
    parts.push('', 'IPV6 (raw):');
    for (const table of RAW_TABLES6) {
      const body = this.ip6tables.listTable(table, LinuxFirewallManager.RAW_FORMAT);
      if (body) parts.push(body);
    }
    return parts.join('\n');
  }

  private cmdShowChains(label: string, chains: readonly string[]): string {
    const parts: string[] = [`IPV4 (${label}):`];
    const v4 = this.iptables.listTable('filter', LinuxFirewallManager.RAW_FORMAT, chains);
    if (v4) parts.push(v4);
    parts.push('', `IPV6 (${label}):`);
    const v6 = this.ip6tables.listTable('filter', LinuxFirewallManager.RAW_FORMAT, chains.map((chain) => chainFor(true, chain)));
    if (v6) parts.push(v6);
    return parts.join('\n');
  }

  private cmdShowAdded(): string {
    const heading = 'Added user rules (see \'ufw status\' for running firewall):';
    const ordered = this.getOrderedRules();
    if (ordered.length === 0) return `${heading}\n(None)`;
    const added: string[] = [];
    for (const rule of ordered) {
      const command = `${rule.route ? 'route ' : ''}${this.ruleCommand(rule)}`;
      if (!added.includes(command)) added.push(command);
    }
    return [heading, ...added.map((command) => `ufw ${command}`)].join('\n');
  }

  private cmdShowListening(): string {
    // Simulated listening ports (UFW doesn't actually know what's listening)
    const lines: string[] = [];
    lines.push('tcp:');
    lines.push('  22 [ ssh ]');
    lines.push('udp:');
    lines.push('  (none)');
    return lines.join('\n');
  }

  private extractProtoFromPort(port: string): string | null {
    const match = port.match(/\/(tcp|udp)$/);
    return match ? match[1] : null;
  }

  private extractPortNum(port: string): string | null {
    if (port === 'Anywhere') return null;
    const match = port.match(/^(\d[\d:,]*)/);
    return match ? match[1] : null;
  }

  // ─── VFS persistence ─────────────────────────────────────────────

  private saveWhenChanged(path: string, text: string): void {
    if (this.vfs.readFile(path) !== text) this.vfs.writeFile(path, text, 0, 0, 0o022);
  }

  private syncToVfs(): void {
    if (!this.vfs) return;
    this.syncConfToVfs();
    const v4Rules = this.rules.filter(r => !r.v6);
    this.saveWhenChanged('/etc/ufw/user.rules', this.generateIptablesRules(v4Rules, false));
    const v6Rules = this.rules.filter(r => r.v6);
    this.saveWhenChanged('/etc/ufw/user6.rules', this.generateIptablesRules(v6Rules, true));
  }

  private syncConfToVfs(): void {
    if (!this.vfs) return;
    const policy = this.policies();
    const conf = [['ENABLED', this.enabled ? 'yes' : 'no'], ['LOGLEVEL', this.logLevel()]] as const;
    this.saveWhenChanged('/etc/ufw/ufw.conf', conf.reduce((text, [key, value]) => setUfwDefault(text, key, value), this.vfs.readFile('/etc/ufw/ufw.conf') ?? ''));
    const defaults = [
      ['DEFAULT_INPUT_POLICY', policy.input], ['DEFAULT_OUTPUT_POLICY', policy.output], ['DEFAULT_FORWARD_POLICY', policy.forward],
      ['DEFAULT_APPLICATION_POLICY', this.defaultApplication.toUpperCase()],
    ] as const;
    this.saveWhenChanged('/etc/default/ufw', defaults.reduce((text, [key, value]) => setUfwDefault(text, key, `"${value}"`), this.vfs.readFile('/etc/default/ufw') ?? ''));
  }

  private generateIptablesRules(rules: UfwRule[], ipv6: boolean): string {
    const prefix = ipv6 ? 'ufw6' : 'ufw';
    const lines: string[] = [
      '*filter',
      `:${prefix}-user-input - [0:0]`,
      `:${prefix}-user-output - [0:0]`,
      `:${prefix}-user-forward - [0:0]`,
      `:${prefix}-user-limit-accept - [0:0]`,
    ];

    // Default policies
    lines.push(`### default incoming: ${this.defaultIncoming}`);
    lines.push(`### default outgoing: ${this.defaultOutgoing}`);
    lines.push('');

    for (const rule of rules) {
      const chain = rule.direction === 'out' ? `${prefix}-user-output` : `${prefix}-user-input`;
      const target = this.actionToIptablesTarget(rule.action, prefix);
      const parts: string[] = [`-A ${chain}`];

      // Interface
      if (rule.iface) {
        parts.push(rule.direction === 'out' ? `-o ${rule.iface}` : `-i ${rule.iface}`);
      }

      // Protocol & port
      const portMatch = rule.port.match(/^(.+)\/(tcp|udp)$/);
      if (portMatch) {
        parts.push(`-p ${portMatch[2]} --dport ${portMatch[1]}`);
      } else if (rule.port !== 'Anywhere' && /^\d+/.test(rule.port)) {
        parts.push(`-p tcp --dport ${rule.port}`);
        parts.push(`-p udp --dport ${rule.port}`);
      } else if (rule.proto) {
        parts.push(`-p ${rule.proto}`);
      }
      if (rule.fromPort) parts.push(`--sport ${rule.fromPort}`);

      // Source
      if (rule.from !== 'Anywhere') {
        parts.push(`-s ${rule.from}`);
      }

      // Destination
      if (rule.to !== 'Anywhere') {
        parts.push(`-d ${rule.to}`);
      }

      if (rule.log) {
        const criteria = parts.slice(1).join(' ');
        const logChain = chain.replace('-user-', '-user-logging-');
        const verdict = rule.action === 'ALLOW' ? 'ALLOW' : rule.action === 'LIMIT' ? 'LIMIT' : 'BLOCK';
        lines.push(`-A ${logChain} ${criteria} ${rule.log === 'log' ? '-m conntrack --ctstate NEW ' : ''}-m limit --limit 3/min --limit-burst 10 -j LOG --log-prefix "[UFW ${verdict}] "`);
        lines.push(`-A ${logChain} ${criteria} -j RETURN`);
        lines.push(`-A ${chain} ${criteria} -j ${logChain}`);
      }
      parts.push(`-j ${target}`);

      // Comment
      if (rule.comment) {
        parts.push(`-m comment --comment '${rule.comment}'`);
      }

      lines.push(parts.join(' '));
    }

    lines.push('COMMIT');
    lines.push('');
    return lines.join('\n');
  }

  private actionToIptablesTarget(action: Action, prefix: string): string {
    switch (action) {
      case 'ALLOW': return 'ACCEPT';
      case 'DENY': return 'DROP';
      case 'REJECT': return 'REJECT';
      case 'LIMIT': return `${prefix}-user-limit-accept`;
    }
  }

  // ─── Usage ───────────────────────────────────────────────────────

  private invalidSyntax(): string {
    return `ERROR: Invalid syntax\n\n${this.showUsage()}`;
  }

  private showUsage(): string {
    return [
      '',
      'Usage: ufw COMMAND',
      '',
      'Commands:',
      ' enable                          enables the firewall',
      ' disable                         disables the firewall',
      ' default ARG                     set default policy',
      ' logging LEVEL                   set logging to LEVEL',
      ' allow ARGS                      add allow rule',
      ' deny ARGS                       add deny rule',
      ' reject ARGS                     add reject rule',
      ' limit ARGS                      add limit rule',
      ' delete RULE|NUM                 delete RULE',
      ' insert NUM RULE                 insert RULE at NUM',
      ' prepend RULE                    prepend RULE',
      ' route RULE                      add route RULE',
      ' route delete RULE|NUM           delete route RULE',
      ' route insert NUM RULE           insert route RULE at NUM',
      ' reload                          reload firewall',
      ' reset                           reset firewall',
      ' status                          show firewall status',
      ' status numbered                 show firewall status as numbered list of RULES',
      ' status verbose                  show verbose firewall status',
      ' show ARG                        show firewall report',
      ' version                         display version information',
      '',
      'Application profile commands:',
      ' app list                        list application profiles',
      ' app info PROFILE                show information on PROFILE',
      ' app update PROFILE              update PROFILE',
      ' app default ARG                 set default application policy',
    ].join('\n');
  }

}
