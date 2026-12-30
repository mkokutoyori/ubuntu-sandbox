import { executeCommandsIn, executeLeaves, executeLegends, missingKeywords, offeredIn, type CliScope } from './execute/executeVocabulary';
import { SNIFFER_SCOPE } from './diag/FortiDiagCommands';
import {
  authFilterWords, debugApplicationWords, debugAuthdWords, testAuthserverWords, debugConsoleWords, flowFilterWords, flowShowWords, flowTraceWords,
  automationWords, bannedIpWords, datasourceWords, gatewayClearWords, haFailoverWords, ipropeGroupWords, ipropeListWords, logFilterWords, sessionFilterWords, synchronizeWords, testApplicationWords,
} from './diag/diagVocabulary';
import { LOG_CATEGORIES } from './log/logCategories';
import { argumentAccepts, type ArgumentSpec, type EnumValue } from '../../../../../cli/ArgumentTypes';
import { CommandTable, type CommandSpec, type TreeNode } from '../../../../../cli/CommandTable';
import { newSession, type CliSession } from '../../../../../cli/CliSession';
import { keywordMatches, parseCommand, tokenize } from '../../../../../cli/CommandParser';
import { complete, type CompletionTrigger, type Suggestion } from '../../../../../cli/CompletionEngine';
import { FortiMessages, FORTI_CONFIG_RETURN } from './FortiMessages';
import { bareDiagnoseBranch } from './diag/bareBranches';
import { DIAGNOSE_BRANCHES, DIAGNOSE_OBJECT_BRANCHES, EXECUTE_BRANCHES, EXECUTE_SILENT_BRANCHES, GET_BRANCHES } from './diag/diagnoseBranches';
import type { FortiAttributeSpec, FortiTableSpec } from './schema/types';
import type { AccessIntent, AccessVerdict } from '../../authz/AccessMatrix';
import type { FortiConfigTree } from './runtime/FortiConfigTree';
import type { FortiNavigator } from './runtime/FortiNavigator';
import { unquote } from './runtime/FortiNavigator';
import type { FortiObject } from './runtime/FortiObject';
import type { FortiTable } from './runtime/FortiTable';

const LEGENDS: ReadonlyArray<readonly [readonly string[], string]> = Object.freeze([
  [['config'], 'Configure object.'],
  [['config', 'firewall'], 'Configure firewall.'],
  [['config', 'firewall', 'service'], 'Configure services.'],
  [['config', 'firewall', 'schedule'], 'Configure schedules.'],
  [['config', 'system'], 'Configure system settings.'],
  [['config', 'system', 'dhcp'], 'Configure DHCP.'],
  [['config', 'router'], 'Configure router.'],
  [['config', 'log'], 'Configure logging.'],
  [['config', 'log', 'syslogd', 'setting'], 'Configure the first syslog collector.'],
  [['config', 'log', 'syslogd2', 'setting'], 'Configure the second syslog collector.'],
  [['config', 'log', 'memory'], 'Configure memory logging.'],
  [['fnsysctl'], 'Underlying system utilities.'],
  [['diagnose'], 'Diagnose facility.'],
  [['diagnose', 'sys'], 'System diagnostics.'],
  [['diagnose', 'sys', 'session'], 'IPv4 session table diagnostics.'],
  [['diagnose', 'sys', 'session6'], 'IPv6 session table diagnostics.'],
  [['diagnose', 'sys', 'sdwan'], 'SD-WAN diagnostics.'],
  [['diagnose', 'sys', 'ha'], 'Cluster diagnostics.'],
  [['diagnose', 'sys', 'ha', 'checksum'], 'Configuration checksums.'],
  [['execute', 'ha'], 'Cluster operations.'],
  [['execute', 'ha', 'failover'], 'Force a failover.'],
  [['diagnose', 'debug'], 'Debug facility.'],
  [['diagnose', 'debug', 'flow'], 'Trace the path a packet follows.'],
  [['diagnose', 'debug', 'application'], 'Debug a daemon.'],
  [['diagnose', 'debug', 'console'], 'Debug console settings.'],
  [['diagnose', 'firewall'], 'Firewall diagnostics.'],
  [['diagnose', 'firewall', 'iprope'], 'Compiled policy table.'],
  [['diagnose', 'firewall', 'fqdn'], 'Resolved FQDN address objects.'],
  [['diagnose', 'firewall', 'vip'], 'Virtual IP table.'],
  [['diagnose', 'firewall', 'ippool'], 'IP pool.'],
  [['diagnose', 'firewall', 'ippool-all'], 'All the IP pools.'],
  [['diagnose', 'firewall', 'proute'], 'Policy route.'],
  [['diagnose', 'firewall', 'proute6'], 'IPv6 policy route.'],
  [['diagnose', 'firewall', 'vip', 'realserver'], 'Real servers of a virtual server.'],
  [['diagnose', 'sniffer'], 'Packet sniffer.'],
  [['diagnose', 'ip'], 'IP layer diagnostics.'],
  [['diagnose', 'ip', 'address'], 'Interface addresses.'],
  [['diagnose', 'ip', 'arp'], 'ARP cache.'],
  [['diagnose', 'snmp'], 'SNMP counter diagnostics.'],
  [['diagnose', 'snmp', 'ip'], 'IP layer SNMP counters.'],
  [['diagnose', 'sys', 'ntp'], 'NTP client diagnostics.'],
  [['diagnose', 'sys', 'top'], 'Show the running processes.'],
  [['diagnose', 'sys', 'checkused'], 'Find what references an object.'],
  [['diagnose', 'sys', 'cmdb'], 'Configuration database diagnostics.'],
  [['diagnose', 'sys', 'cmdb', 'refcnt'], 'Datasource reference counters.'],
  [['diagnose', 'autoupdate'], 'FortiGuard update facility.'],
  [['diagnose', 'hardware'], 'Hardware information.'],
  [['diagnose', 'hardware', 'sysinfo'], 'System hardware information.'],
  [['diagnose', 'hardware', 'deviceinfo'], 'Hardware device information.'],
  [['diagnose', 'test'], 'Application test facility.'],
  [['diagnose', 'test', 'application'], 'Test a daemon.'],
  [['diagnose', 'test', 'authserver'], 'Test an authentication server.'],
  [['diagnose', 'debug', 'authd'], 'Authentication daemon state.'],
  [['execute', 'ping'], 'Send ICMP echo requests.'],
  [['execute', 'ping6'], 'Send IPv6 ICMP echo requests.'],
  [['diagnose', 'ipv6'], 'IPv6 diagnostics.'],
  [['get', 'router', 'info6'], 'IPv6 routing information.'],
  [['execute', 'traceroute'], 'Trace the route to a destination.'],
  [['execute', 'dhcp'], 'DHCP server operations.'],
  [['execute', 'time'], 'Display or set the system time.'],
  [['execute', 'date'], 'Display or set the system date.'],
  [['execute'], 'Execute static commands.'],
  [['execute', 'log'], 'Log operations.'],
  [['execute', 'log', 'filter'], 'Set the log display filter.'],
  [['execute', 'log', 'filter', 'category'], 'Restrict the display to one log category.'],
  [['get'], 'Get dynamic and system information.'],
  [['set'], 'Set a field value.'],
  [['unset'], 'Reset a field to its default.'],
  [['append'], 'Append a value to a list.'],
  [['select'], 'Select a value from a list.'],
  [['unselect'], 'Remove a value from a list.'],
]);

export const VALUE_LIST_VERBS = Object.freeze(
  ['set', 'append', 'select', 'unselect'] as const);

export const FORTI_TOKENS = Object.freeze({ escapesAnyCharacter: true, singleQuotes: true });

const FORTI_MODES = Object.freeze({ forti: { parent: null } });
const FORTI_PROMPTS = Object.freeze({ forti: '{host} # ' });
const MODE = ['forti'];

const DYNAMIC_ARGUMENT_SOURCES: readonly string[] = Object.freeze([
  'system interface', 'vpn ipsec phase1-interface', 'system link-monitor', 'system sdwan health-check',
]);

export interface SocleDeps {
  readonly tree: FortiConfigTree;
  readonly nav: FortiNavigator;
  readonly hostname: () => string;
  readonly device: unknown;
  readonly candidatesFor: (targets: readonly string[]) => readonly EnumValue[];
  readonly view: (rest: readonly string[], full: boolean) => string;
  readonly inspect: (rest: readonly string[]) => string;
  readonly diagnose: (rest: readonly string[]) => string;
  readonly fnsysctl: (rest: readonly string[]) => string;
  readonly runExecute: (rest: readonly string[]) => string;
  readonly haClustered?: () => boolean;
  readonly leaveCli: () => string;
  readonly enterGlobal: () => string;
  readonly runInScope?: (scope: string, command: string) => string;
  readonly globalScope?: () => boolean;
  readonly authorize?: (spec: FortiTableSpec, intent: AccessIntent) => AccessVerdict;
  readonly principal?: () => string;
  readonly vdomNames?: () => readonly string[];
  readonly mayLeaveVdom?: () => boolean;
  readonly eraseableDisks?: () => readonly string[];
  readonly enterVdom?: (name: string) => string;
  readonly adminSessions?: () => readonly {
    readonly index: number; readonly username: string;
    readonly type: string; readonly from: string;
  }[];
  readonly disconnectAdminSession?: (index: string) => string;
}

export interface FortiOutcome {
  readonly handled: boolean;
  readonly output: string;
}

const UNHANDLED: FortiOutcome = Object.freeze({ handled: false, output: '' });

function done(output: string): FortiOutcome {
  return { handled: true, output };
}

export function existingEntryHelp(key: string): string {
  return `Existing entry ${key}.`;
}

export function branchHelp(spec: { help: string } | undefined, word: string): string {
  return spec ? spec.help : `Configure ${word}.`;
}

const KEPT_CONTEXTS = 6;

export class FortiSocle {
  private readonly cache = new Map<string, CommandTable>();

  constructor(private readonly deps: SocleDeps) {}

  execute(line: string): FortiOutcome {
    const table = this.contextTable();
    const session = this.session();
    const parsed = parseCommand(table, line, session, FORTI_TOKENS);

    switch (parsed.status) {
      case 'empty': return done('');
      case 'ambiguous':
        return done(FortiMessages.ambiguous(parsed.token, parsed.candidates));
      case 'incomplete':
        return done(this.incompleteFor(line));
      case 'invalid': return UNHANDLED;
      case 'ok': {
        const output = parsed.spec.run(session, parsed.args);
        return done(typeof output === 'string' ? output : '');
      }
    }
  }

  private incompleteFor(line: string): string {
    const verb = this.canonicalWords(line.trim().split(/\s+/).slice(0, 1))[0];
    if (verb === 'edit' || verb === 'delete') return '';
    if (verb === 'config') {
      const typed = this.canonicalWords(line.trim().split(/\s+/)).slice(1);
      if (this.deps.tree.spec(typed)?.keyOnConfigLine === true) return FortiMessages.incompleteConfigKey();
      return FortiMessages.incompleteObject(FORTI_CONFIG_RETURN);
    }
    if (verb === 'diagnose') {
      const typed = line.trim().split(/\s+/);
      const bare = bareDiagnoseBranch(this.canonicalWords(typed).slice(1));
      if (bare !== undefined) return bare;
    }
    if (verb === 'get' || verb === 'show' || verb === 'diagnose' || verb === 'execute') return FortiMessages.incompleteObject();
    return FortiMessages.incomplete('the rest of the command');
  }

  suggestions(input: string, trigger: CompletionTrigger): readonly Suggestion[] {
    return complete(this.contextTable(), input, this.session(), trigger).suggestions;
  }

  completion(input: string): string | undefined {
    return complete(this.contextTable(), input, this.session(), 'TAB').completion;
  }

  canonicalWords(words: readonly string[], pending: readonly string[] | null = null): readonly string[] {
    const table = this.contextTable();
    const session = this.session();
    let node = table.rootNode();
    const out: string[] = [];

    const consumes = (from: TreeNode, rest: readonly string[]): boolean =>
      rest.length === 0
      || keywordMatches(from, rest[0], table, session)
        .some(child => consumes(child, rest.slice(1)));

    for (const [index, word] of words.entries()) {
      let matches = keywordMatches(node, word, table, session);
      if (matches.length > 1 && pending !== null) {
        const following = [...words.slice(index + 1), ...pending];
        const readable = matches.filter(match => consumes(match, following));
        if (readable.length > 0) matches = readable;
      }
      const child = matches.length === 1 ? matches[0] : undefined;
      if (child?.keyword === undefined) return [...out, ...words.slice(out.length)];
      out.push(child.keyword);
      node = child;
    }
    return out;
  }

  private session(): CliSession {
    return newSession(this.deps.hostname(), this.deps.device, {
      hierarchy: FORTI_MODES, prompts: FORTI_PROMPTS,
      topLevel: 'forti', execLevel: 'forti', initialMode: 'forti',
    });
  }

  private contextTable(): CommandTable {
    const key = this.contextKey();
    const cached = this.cache.get(key);
    if (cached) {
      this.cache.delete(key);
      this.cache.set(key, cached);
      return cached;
    }

    const table = new CommandTable();
    for (const spec of this.contextSpecs()) table.declare(spec);
    for (const [path, legend] of [...executeLegends(this.where()), ...LEGENDS]) table.describePath(path, legend);
    this.cache.set(key, table);
    if (this.cache.size > KEPT_CONTEXTS) this.cache.delete(this.cache.keys().next().value as string);
    return table;
  }

  private contextKey(): string {
    const principal = this.deps.principal ? this.deps.principal() : '';
    const object = this.deps.nav.currentObject();
    if (object) {
      const shape = object.availableAttributes().map(a => a.name).join(',');
      return `object:${principal}:${object.spec.path.join(' ')}:${shape}`
        + `:${this.referenceStamp(object)}`
        + (object.spec.scopeOnly ? `:${this.operationStamp()}` : '');
    }
    const table = this.deps.nav.currentTable();
    if (table) {
      return `table:${principal}:${table.spec.path.join(' ')}:${table.keys().join(',')}`;
    }
    return `root:${principal}:${this.deps.tree.specPaths().length}:${this.operationStamp()}`;
  }

  private namedStamp(): string {
    return DYNAMIC_ARGUMENT_SOURCES
      .map(source => this.deps.candidatesFor([source]).map(candidate => candidate.keyword).join(','))
      .join(';');
  }

  private operationStamp(): string {
    return `${this.where()}:${this.namedStamp()}`
      + `:${(this.deps.vdomNames?.() ?? []).join(',')}`
      + `:${(this.deps.adminSessions?.() ?? []).map(s => s.index).join(',')}`;
  }

  private where(): CliScope {
    return this.deps.globalScope?.() ? 'global' : 'vdom';
  }

  private referenceStamp(object: FortiObject): string {
    const parts: string[] = [];
    for (const attribute of object.availableAttributes()) {
      if (!attribute.referenceTo) continue;
      parts.push(this.deps.candidatesFor(attribute.referenceTo).map(v => v.keyword).join('|'));
    }
    return parts.join(';');
  }

  private contextSpecs(): CommandSpec[] {
    const object = this.deps.nav.currentObject();
    if (object) return this.objectSpecs(object);

    const table = this.deps.nav.currentTable();
    if (table) return this.tableSpecs(table);

    return this.rootSpecs();
  }

  private branchSpecs(): CommandSpec[] {
    const out: CommandSpec[] = [];
    for (const path of this.deps.tree.specPaths()) {
      const spec = this.deps.tree.spec(path);
      if (!spec || spec.scopeOnly) continue;

      const verdict = this.verdict(spec, 'write');
      if (verdict === 'absent') continue;

      const refused = () => FortiMessages.noPermission(path.join(' '));
      if (spec.keyOnConfigLine === true) {
        out.push(this.withArgument(
          `config ${path.join(' ')}`,
          ['config', ...path, {
            name: 'key', type: 'WORD', description: 'Message name.',
            alternatives: (spec.predefined ?? []).map(name => ({
              keyword: name, description: 'Replacement message.',
            })),
          }], spec.help,
          (_session, args) => verdict === 'read-only'
            ? refused()
            : this.deps.nav.descend([...path, unquote(args.key ?? '')]),
        ));
        continue;
      }
      out.push(this.plain(
        `config ${path.join(' ')}`, ['config', ...path], spec.help,
        () => verdict === 'read-only' ? refused() : this.deps.nav.descend(path),
      ));
    }
    return out;
  }

  private verdict(spec: FortiTableSpec, intent: AccessIntent): AccessVerdict {
    return this.deps.authorize ? this.deps.authorize(spec, intent) : 'run';
  }

  private rootSpecs(): CommandSpec[] {
    const out: CommandSpec[] = [
      { ...this.plain('config global', ['config', 'global'],
        'Enter the global configuration scope.',
        () => this.deps.enterGlobal()),
      reachableWhen: () => this.deps.mayLeaveVdom?.() !== false },
      { ...this.plain('config vdom', ['config', 'vdom'],
        'Configure virtual domain.',
        () => this.deps.nav.descend(['vdom'])),
      reachableWhen: () => this.deps.mayLeaveVdom?.() !== false || (this.deps.vdomNames?.() ?? []).length > 1 },
      this.plain('fnsysctl ifconfig', ['fnsysctl', 'ifconfig'],
        'Show the kernel interface table.',
        () => this.deps.fnsysctl(['ifconfig'])),
      { ...this.withArgument('sudo', ['sudo',
        { name: 'scope', type: 'WORD', description: 'Scope of the command.', alternatives: this.sudoScopes() },
        { name: 'command', type: 'REST', description: 'Command to execute.' }],
        'Execute a command in the global scope or in a virtual domain.',
        (_session, args) => this.deps.runInScope?.(unquote(args.scope ?? ''), args.command ?? '') ?? ''),
      reachableWhen: () => (this.deps.vdomNames?.() ?? []).length > 1 },
      this.plain('exit', ['exit'], 'Exit the CLI.', () => this.deps.leaveCli()),
      this.plain('quit', ['quit'], 'Exit the CLI.', () => this.deps.leaveCli()),
    ];
    out.push(...this.branchSpecs());
    out.push(...this.viewSpecs());
    out.push(...this.operationSpecs());
    return out;
  }

  private sudoScopes(): readonly { readonly keyword: string; readonly description: string }[] {
    return [...(this.deps.mayLeaveVdom?.() === false ? [] : [{ keyword: 'global', description: 'Global scope.' }]),
      ...(this.deps.vdomNames?.() ?? []).map(name => ({ keyword: name, description: 'Virtual domain.' }))];
  }

  private operationSpecs(): CommandSpec[] {
    const out: CommandSpec[] = [
      ...this.diagnoseSpecs(),
      ...this.enterVdomSpecs(),
      ...this.eraseDiskSpecs(),
      ...this.adminSessionSpecs(),
    ];
    out.push(...this.vocabularySpecs(out));
    out.push(...this.executeSpecs(new Set(out.map(spec => spec.id))));
    out.push(this.withArgument('execute', ['execute',
      { name: 'command', type: 'REST', description: 'Command to execute.' }],
      'Execute static commands.',
      (_s, args) => this.deps.runExecute((args.command ?? '').split(/\s+/).filter(Boolean))));
    return out;
  }

  private vocabularySpecs(existing: readonly CommandSpec[]): CommandSpec[] {
    const declared = new Set<string>();
    const prefixes = new Set<string>();
    for (const spec of existing) {
      declared.add(spec.id);
      const words = spec.path.filter((part): part is string => typeof part === 'string');
      for (let length = 1; length <= words.length; length++) prefixes.add(words.slice(0, length).join(' '));
    }
    const out: CommandSpec[] = [];
    const absent = (key: string): boolean => !prefixes.has(key) && !declared.has(key);
    for (const [verb, branches] of [['diagnose', DIAGNOSE_BRANCHES], ['get', GET_BRANCHES], ['execute', EXECUTE_BRANCHES]] as const) {
      for (const [word, help, children] of branches) {
        const branchKey = `${verb} ${word}`;
        if (!absent(branchKey)) continue;
        if (verb === 'get') {
          const shadowed = [...new Set(this.deps.tree.specPaths().map(path => path[0]))]
            .filter((head): head is string => head !== undefined && head !== word && word.startsWith(head) && absent(`get ${head}`));
          for (const head of shadowed) {
            out.push(this.withArgument(`get ${head}`, ['get', head, {
              name: 'rest', type: 'REST', optional: true, leadingOnly: true, description: 'Object path.',
            }], 'Get dynamic and system information.',
            (_session, args) => this.deps.inspect([head, ...words(args.rest)])));
            declared.add(`get ${head}`);
          }
        }
        {
          const bare = EXECUTE_SILENT_BRANCHES.includes(word) && verb === 'execute'
            ? () => ''
            : verb !== 'diagnose' || DIAGNOSE_OBJECT_BRANCHES.includes(word)
            ? () => FortiMessages.incompleteObject()
            : () => FortiMessages.noAttributeInput();
          out.push(verb === 'execute'
            ? this.withArgument(branchKey, [verb, word, { name: 'rest', type: 'REST', optional: true, description: help }], help,
              (_session, args) => {
                const token = (args.rest ?? '').split(/\s+/).filter(Boolean)[0];
                return token === undefined ? bare() : FortiMessages.parseError(token, 'unexpected argument.');
              })
            : this.plain(branchKey, [verb, word], help, bare));
        }
        for (const [child, childHelp] of children) {
          const childKey = `${branchKey} ${child}`;
          if (!absent(childKey)) continue;
          out.push(this.withArgument(childKey, [verb, word, child,
            { name: 'rest', type: 'REST', optional: true, description: childHelp }],
          childHelp, () => FortiMessages.unmodelledDiagnose(`${word} ${child}`, verb)));
        }
      }
    }
    return out;
  }

  private enterVdomSpecs(): CommandSpec[] {
    const enter = this.deps.enterVdom;
    if (!enter) return [];
    return [this.withArgument('execute enter',
      ['execute', 'enter', {
        name: 'vdom', type: 'WORD', optional: true, description: 'VDOM name.',
        alternatives: (this.deps.vdomNames?.() ?? []).map(name => ({
          keyword: name, description: 'Virtual domain.',
        })),
      }],
      'Select virtual domain.',
      (_session, args) => enter(args.vdom ?? ''))];
  }

  private eraseDiskSpecs(): CommandSpec[] {
    const disks = this.deps.eraseableDisks?.() ?? [];
    if (disks.length === 0) return [];
    return [this.withArgument('execute erase-disk',
      ['execute', 'erase-disk', {
        name: 'disk', type: 'WORD', optional: true, description: 'Disk name.',
        alternatives: disks.map(name => ({
          keyword: name, description: 'Installed disk.',
        })),
      }],
      'Erase a disk.',
      (_session, args) => this.deps.runExecute(
        ['erase-disk', ...(args.disk ? [args.disk] : [])]))];
  }

  private adminSessionSpecs(): CommandSpec[] {
    const disconnect = this.deps.disconnectAdminSession;
    if (!disconnect) return [];
    return [this.withArgument('execute disconnect-admin-session',
      ['execute', 'disconnect-admin-session', {
        name: 'index', type: 'INT', description: 'Index of the session to disconnect.',
        alternatives: (this.deps.adminSessions?.() ?? []).map(session => ({
          keyword: String(session.index),
          description: `${session.username} ${session.type} from ${session.from}.`,
        })),
      }],
      'Disconnect a logged-in administrator.',
      (_session, args) => disconnect(args.index ?? ''))];
  }

  private executeLeafSpecs(declared: ReadonlySet<string>): CommandSpec[] {
    const out: CommandSpec[] = [];
    for (const command of executeCommandsIn(this.where())) {
      for (const leaf of executeLeaves(command)) {
        const id = `execute ${command.name} ${leaf.words.join(' ')}`;
        if (declared.has(id)) continue;
        const argument: ArgumentSpec[] = leaf.argument === undefined ? [] : [{
          name: 'rest', type: 'REST', optional: true, description: leaf.argument,
        }];
        const spec = this.withArgument(id, ['execute', command.name, ...leaf.words, ...argument],
          leaf.description,
          (_s, args) => this.deps.runExecute([command.name, ...leaf.words, ...words(args.rest)]));
        out.push(command.name === 'ha' ? { ...spec, reachableWhen: () => this.deps.haClustered?.() ?? true } : spec);
      }
    }
    return out;
  }

  private executeSpecs(declared: ReadonlySet<string>): CommandSpec[] {
    return [...this.executeLeafSpecs(declared), ...this.executeCommandSpecs(declared)];
  }

  private executeCommandSpecs(declared: ReadonlySet<string>): CommandSpec[] {
    return executeCommandsIn(this.where())
      .filter(command => !declared.has(`execute ${command.name}`))
      .map(command => this.withArgument(
      `execute ${command.name}`,
      ['execute', command.name, {
        name: 'rest', type: 'REST', optional: true, description: command.help,
        ...(command.options ? { alternatives: [...command.options] } : {}),
      }],
      command.help,
      (_s, args) => {
        const tail = (args.rest ?? '').split(/\s+/).filter(Boolean);
        const missing = command.name === 'ha' && this.deps.haClustered?.() === false ? null : missingKeywords(command, tail);
        if (missing !== null) {
          return FortiMessages.incomplete(missing.map(keyword => `\`${keyword}\``).join(' or '));
        }
        return this.deps.runExecute([command.name, ...tail]);
      },
      ));
  }

  private diagnoseSpecs(): CommandSpec[] {
    const rest = (name: string, description: string): ArgumentSpec => ({
      name, type: 'REST', optional: true, description,
    });
    const keywords = (name: string, description: string, alternatives: readonly EnumValue[]): ArgumentSpec => ({
      name, type: 'REST', optional: true, description, alternatives, leadingOnly: true,
    });
    const named = (name: string, description: string, source: string, extra: readonly EnumValue[] = []): ArgumentSpec => ({
      name, type: 'REST', optional: true, description, leadingOnly: true,
      alternatives: [...extra, ...this.deps.candidatesFor([source]).filter(candidate => candidate.description !== 'Predefined object.')],
    });
    const run = (path: readonly string[]) =>
      (_s: CliSession, args: Readonly<Record<string, string>>): string =>
        this.deps.diagnose([...path, ...words(args.rest)]);
    const run2 = (words: readonly string[]) =>
      (_s: CliSession, args: Readonly<Record<string, string>>): string =>
        this.deps.runExecute([...words, ...(args.rest ?? '').split(/\s+/).filter(Boolean)]);

    return [
      this.withArgument('diagnose sys session list',
        ['diagnose', 'sys', 'session', 'list'], 'List the IPv4 session table.',
        run(['sys', 'session', 'list'])),
      this.withArgument('diagnose sys session6 list',
        ['diagnose', 'sys', 'session6', 'list'], 'List the IPv6 session table.',
        run(['sys', 'session6', 'list'])),
      this.plain('diagnose ip address list',
        ['diagnose', 'ip', 'address', 'list'], 'List the interface addresses.',
        () => this.deps.diagnose(['ip', 'address', 'list'])),
      this.plain('diagnose ip arp list',
        ['diagnose', 'ip', 'arp', 'list'], 'List the ARP cache.',
        () => this.deps.diagnose(['ip', 'arp', 'list'])),
      this.plain('diagnose user device list',
        ['diagnose', 'user', 'device', 'list'], 'List the devices detected on the network.',
        () => this.deps.diagnose(['user', 'device', 'list'])),
      this.withArgument('diagnose sys checkused',
        ['diagnose', 'sys', 'checkused', keywords('rest', '<path.object.mkey> <value>', datasourceWords(this.deps.tree.specPaths()))],
        'Find what references an object.', run(['sys', 'checkused'])),
      this.plain('diagnose ipv6 address list',
        ['diagnose', 'ipv6', 'address', 'list'], 'List the IPv6 interface addresses.',
        () => this.deps.diagnose(['ipv6', 'address', 'list'])),
      this.plain('diagnose ipv6 neighbor-cache list',
        ['diagnose', 'ipv6', 'neighbor-cache', 'list'], 'List the neighbour cache.',
        () => this.deps.diagnose(['ipv6', 'neighbor-cache', 'list'])),
      this.withArgument('diagnose sys cmdb refcnt show',
        ['diagnose', 'sys', 'cmdb', 'refcnt', 'show',
          keywords('rest', '<path.object.attribute> <value>', datasourceWords(this.deps.tree.specPaths()))],
        'Show what references a configuration object.',
        run(['sys', 'cmdb', 'refcnt', 'show'])),
      this.plain('diagnose log test',
        ['diagnose', 'log', 'test'], 'Test miglog.',
        () => this.deps.diagnose(['log', 'test'])),
      this.plain('diagnose lldprx neighbor summary',
        ['diagnose', 'lldprx', 'neighbor', 'summary'],
        'List the LLDP neighbours heard on every interface.',
        () => this.deps.diagnose(['lldprx', 'neighbor', 'summary'])),
      this.withArgument('diagnose lldprx port neighbor details',
        ['diagnose', 'lldprx', 'port', 'neighbor', 'details', named('rest', '<interface>', 'system interface')],
        'Show every TLV of the LLDP neighbours heard on one interface.',
        (_session, args) =>
          this.deps.diagnose(['lldprx', 'port', 'neighbor', 'details', ...words(args.rest)])),
      this.plain('diagnose netlink interface list',
        ['diagnose', 'netlink', 'interface', 'list'],
        'List the interfaces with their kernel counters.',
        () => this.deps.diagnose(['netlink', 'interface', 'list'])),
      this.withArgument('diagnose netlink interface list name',
        ['diagnose', 'netlink', 'interface', 'list', rest('rest', '<interface>')],
        'Show one interface with its kernel counters.',
        (_session, args) =>
          this.deps.diagnose(['netlink', 'interface', 'list', ...words(args.rest)])),
      this.plain('diagnose netlink aggregate list',
        ['diagnose', 'netlink', 'aggregate', 'list'],
        'List the aggregate interfaces of this virtual domain.',
        () => this.deps.diagnose(['netlink', 'aggregate', 'list'])),
      this.withArgument('diagnose netlink aggregate name',
        ['diagnose', 'netlink', 'aggregate', 'name', rest('rest', '<aggregate>')],
        'Show the LACP state of an aggregate interface.',
        (_session, args) =>
          this.deps.diagnose(['netlink', 'aggregate', 'name', ...words(args.rest)])),
      this.withArgument('diagnose netlink port',
        ['diagnose', 'netlink', 'port', rest('rest', '<aggregate> [filter]')],
        'Show which member port a flow would leave by.',
        (_session, args) =>
          this.deps.diagnose(['netlink', 'port', ...words(args.rest)])),
      this.plain('diagnose netlink brctl list',
        ['diagnose', 'netlink', 'brctl', 'list'],
        'List the bridge instances, one per virtual domain.',
        () => this.deps.diagnose(['netlink', 'brctl', 'list'])),
      this.withArgument('diagnose netlink brctl name host',
        ['diagnose', 'netlink', 'brctl', 'name', 'host', rest('rest', '<bridge>')],
        'Show the forwarding database of a bridge instance.',
        (_session, args) =>
          this.deps.diagnose(['netlink', 'brctl', 'name', 'host', ...words(args.rest)])),
      this.plain('diagnose hardware sysinfo conserve',
        ['diagnose', 'hardware', 'sysinfo', 'conserve'],
        'Show the memory conserve mode state and its thresholds.',
        () => this.deps.diagnose(['hardware', 'sysinfo', 'conserve'])),
      this.withArgument('diagnose ip route list',
        ['diagnose', 'ip', 'route', 'list', { name: 'rest', type: 'REST', optional: true, description: 'List routing table.' }],
        'List routing table. [Take 0-14 arg(s)]',
        run(['ip', 'route', 'list'])),
      this.plain('diagnose hardware deviceinfo disk',
        ['diagnose', 'hardware', 'deviceinfo', 'disk'],
        'Information about all disks.',
        () => this.deps.diagnose(['hardware', 'deviceinfo', 'disk'])),
      this.withArgument('diagnose hardware deviceinfo nic',
        ['diagnose', 'hardware', 'deviceinfo', 'nic', named('rest', 'Interface name.', 'system interface')],
        'Show the network interface counters.',
        run(['hardware', 'deviceinfo', 'nic'])),
      this.plain('diagnose hardware sysinfo memory',
        ['diagnose', 'hardware', 'sysinfo', 'memory'],
        'Show the kernel memory counters.',
        () => this.deps.diagnose(['hardware', 'sysinfo', 'memory'])),
      this.plain('diagnose autoupdate versions',
        ['diagnose', 'autoupdate', 'versions'],
        'Show the FortiGuard database versions.',
        () => this.deps.diagnose(['autoupdate', 'versions'])),
      this.withArgument('diagnose user banned-ip',
        ['diagnose', 'user', 'banned-ip', keywords('rest', '<add|clear|delete|list>', bannedIpWords())],
        'Banned IP addresses.', run(['user', 'banned-ip'])),
      this.withArgument('diagnose automation',
        ['diagnose', 'automation', keywords('rest', 'test <stitch name>', automationWords())],
        'Diagnose commands for automation stitches.', run(['automation'])),
      this.withArgument('diagnose test authserver',
        ['diagnose', 'test', 'authserver', keywords('rest', '<server type> ...', testAuthserverWords())],
        'Test an authentication server.', run(['test', 'authserver'])),
      this.withArgument('diagnose debug authd',
        ['diagnose', 'debug', 'authd', keywords('rest', 'fsso <list|server-status|summary>', debugAuthdWords())],
        'Authentication daemon state.', run(['debug', 'authd'])),
      this.plain('diagnose test application show', ['diagnose', 'test', 'application'],
        'Test a daemon.', () => this.deps.diagnose(['test', 'application'])),
      this.withArgument('diagnose test application',
        ['diagnose', 'test', 'application', keywords('rest', '<daemon> <level>', testApplicationWords())],
        'Query a daemon.', run(['test', 'application'])),
      this.plain('diagnose firewall vip list',
        ['diagnose', 'firewall', 'vip', 'list'], 'List the virtual IPs.',
        () => this.deps.diagnose(['firewall', 'vip', 'list'])),
      this.plain('diagnose firewall vip realserver list',
        ['diagnose', 'firewall', 'vip', 'realserver', 'list'],
        'List the real servers and their health.',
        () => this.deps.diagnose(['firewall', 'vip', 'realserver', 'list'])),
      this.plain('diagnose firewall vip realserver clear',
        ['diagnose', 'firewall', 'vip', 'realserver', 'clear'],
        'Clear the real server connection counters.',
        () => this.deps.diagnose(['firewall', 'vip', 'realserver', 'clear'])),
      this.plain('diagnose firewall ippool-all list',
        ['diagnose', 'firewall', 'ippool-all', 'list'], 'List the IP pools of the VDOM.',
        () => this.deps.diagnose(['firewall', 'ippool-all', 'list'])),
      this.plain('diagnose firewall ippool list',
        ['diagnose', 'firewall', 'ippool', 'list'], 'List the port block allocation IP pools.',
        () => this.deps.diagnose(['firewall', 'ippool', 'list'])),
      ...([['pba', 'List the allocated port blocks.'], ['nat-ip', 'List the NAT IP addresses in use.'], ['user', 'List the user IP addresses.']] as const)
        .map(([view, help]) => this.plain(`diagnose firewall ippool list ${view}`,
          ['diagnose', 'firewall', 'ippool', 'list', view], help,
          () => this.deps.diagnose(['firewall', 'ippool', 'list', view]))),
      this.plain('diagnose firewall fqdn list',
        ['diagnose', 'firewall', 'fqdn', 'list'], 'List the resolved FQDN objects.',
        () => this.deps.diagnose(['firewall', 'fqdn', 'list'])),
      this.plain('diagnose firewall proute list',
        ['diagnose', 'firewall', 'proute', 'list'], 'List policy routing.',
        () => this.deps.diagnose(['firewall', 'proute', 'list'])),
      this.withArgument('diagnose firewall proute clear',
        ['diagnose', 'firewall', 'proute', 'clear', rest('rest', 'Policy route ID.')],
        'Clear policy routing stats.', run(['firewall', 'proute', 'clear'])),
      this.plain('diagnose firewall proute6 list',
        ['diagnose', 'firewall', 'proute6', 'list'], 'List IPv6 policy routing.',
        () => this.deps.diagnose(['firewall', 'proute6', 'list'])),
      this.withArgument('diagnose sys top',
        ['diagnose', 'sys', 'top', rest('rest', '<delay> <lines>')],
        'Show the running processes.', run(['sys', 'top'])),
      this.plain('diagnose sys ntp status',
        ['diagnose', 'sys', 'ntp', 'status'], 'Show the NTP synchronisation state.',
        () => this.deps.diagnose(['sys', 'ntp', 'status'])),
      this.plain('execute log fortianalyzer test-connectivity',
        ['execute', 'log', 'fortianalyzer', 'test-connectivity'],
        'Test the connection to FortiAnalyzer.',
        () => this.deps.runExecute(['log', 'fortianalyzer', 'test-connectivity'])),
      this.plain('execute log display', ['execute', 'log', 'display'],
        'Display the filtered log records.',
        () => this.deps.runExecute(['log', 'display'])),
      this.withArgument('execute log list',
        ['execute', 'log', 'list', {
          name: 'category', type: 'WORD', optional: true,
          description: 'Log category.',
          alternatives: LOG_CATEGORIES.map(entry => ({
            keyword: String(entry.index), description: entry.name,
          })),
        }],
        'List current and rolled log files info.',
        (_s, args) => this.deps.runExecute(
          ['log', 'list', ...(args.category ? [args.category] : [])])),
      this.withArgument('execute log filter',
        ['execute', 'log', 'filter', keywords('rest', 'Filter criterion.', logFilterWords())],
        'Set the log display filter.', run2(['log', 'filter'])),
      this.withArgument('execute log filter category',
        ['execute', 'log', 'filter', 'category', {
          name: 'category', type: 'WORD', optional: true,
          description: 'Log category.',
          alternatives: LOG_CATEGORIES.map(entry => ({
            keyword: String(entry.index), description: entry.name,
          })),
        }],
        'Restrict the display to one log category.',
        (_s, args) => this.deps.runExecute(
          ['log', 'filter', 'category', ...(args.category ? [args.category] : [])])),
      this.withArgument('execute time',
        ['execute', 'time', rest('rest', 'New time, <hh:mm:ss>.')],
        'Display or set the system time.', run2(['time'])),
      this.withArgument('execute date',
        ['execute', 'date', rest('rest', 'New date, <yyyy-mm-dd>.')],
        'Display or set the system date.', run2(['date'])),
      this.plain('diagnose sys session stat',
        ['diagnose', 'sys', 'session', 'stat'], 'IPv4 session table statistics.',
        () => this.deps.diagnose(['sys', 'session', 'stat'])),
      this.plain('diagnose ips anomaly list',
        ['diagnose', 'ips', 'anomaly', 'list'], 'IPS and DoS anomaly meters.',
        () => this.deps.diagnose(['ips', 'anomaly', 'list'])),
      this.plain('diagnose sys session6 stat',
        ['diagnose', 'sys', 'session6', 'stat'], 'IPv6 session table statistics.',
        () => this.deps.diagnose(['sys', 'session6', 'stat'])),
      this.plain('diagnose snmp ip frags',
        ['diagnose', 'snmp', 'ip', 'frags'], 'IP fragment reassembly counters.',
        () => this.deps.diagnose(['snmp', 'ip', 'frags'])),
      this.withArgument('diagnose sys session filter',
        ['diagnose', 'sys', 'session', 'filter', keywords('rest', 'Filter criterion.', sessionFilterWords())],
        'Set the IPv4 session table filter.', run(['sys', 'session', 'filter'])),
      this.plain('diagnose sys session clear',
        ['diagnose', 'sys', 'session', 'clear'],
        'Clear IPv4 sessions matching the filter.',
        () => this.deps.diagnose(['sys', 'session', 'clear'])),
      this.withArgument('diagnose sys session6 filter',
        ['diagnose', 'sys', 'session6', 'filter', keywords('rest', 'Filter criterion.', sessionFilterWords())],
        'Set the IPv6 session table filter.', run(['sys', 'session6', 'filter'])),
      this.plain('diagnose sys session6 clear',
        ['diagnose', 'sys', 'session6', 'clear'],
        'Clear IPv6 sessions matching the filter.',
        () => this.deps.diagnose(['sys', 'session6', 'clear'])),
      this.plain('diagnose sys sdwan health-check',
        ['diagnose', 'sys', 'sdwan', 'health-check'],
        'Show what every SD-WAN health check measured.',
        () => this.deps.diagnose(['sys', 'sdwan', 'health-check'])),
      this.withArgument('diagnose sys sdwan health-check status',
        ['diagnose', 'sys', 'sdwan', 'health-check', 'status', named('rest', 'Health check name.', 'system sdwan health-check')],
        'Show what each SD-WAN health check measured.',
        run(['sys', 'sdwan', 'health-check', 'status'])),
      this.withArgument('diagnose sys link-monitor interface',
        ['diagnose', 'sys', 'link-monitor', 'interface', { ...named('rest', 'Interface name.', 'system interface'), optional: true }],
        'interface quality.',
        run(['sys', 'link-monitor', 'interface'])),
      this.withArgument('diagnose sys link-monitor status',
        ['diagnose', 'sys', 'link-monitor', 'status', named('rest', 'Link monitor name.', 'system link-monitor')],
        'Show what each link health monitor measured.',
        run(['sys', 'link-monitor', 'status'])),
      this.plain('diagnose sys vxlan device list',
        ['diagnose', 'sys', 'vxlan', 'device', 'list'], 'Display VXLAN devices.',
        () => this.deps.diagnose(['sys', 'vxlan', 'device', 'list'])),
      this.plain('diagnose sys vxlan fdb list',
        ['diagnose', 'sys', 'vxlan', 'fdb', 'list'], 'Display VXLAN forwarding DB.',
        () => this.deps.diagnose(['sys', 'vxlan', 'fdb', 'list'])),
      this.withArgument('diagnose sys vxlan fdb list name',
        ['diagnose', 'sys', 'vxlan', 'fdb', 'list', named('rest', 'Interface name.', 'system vxlan')],
        'Display the VXLAN forwarding DB of one interface.', run(['sys', 'vxlan', 'fdb', 'list'])),
      this.plain('diagnose sys vxlan fdb stat',
        ['diagnose', 'sys', 'vxlan', 'fdb', 'stat'], 'Display VXLAN forwarding DB statistics.',
        () => this.deps.diagnose(['sys', 'vxlan', 'fdb', 'stat'])),
      this.plain('diagnose sys sdwan zone',
        ['diagnose', 'sys', 'sdwan', 'zone'],
        'List the SD-WAN zones and their interfaces.',
        () => this.deps.diagnose(['sys', 'sdwan', 'zone'])),
      this.plain('diagnose sys sdwan member',
        ['diagnose', 'sys', 'sdwan', 'member'], 'List the SD-WAN members.',
        () => this.deps.diagnose(['sys', 'sdwan', 'member'])),
      this.withArgument('diagnose sys sdwan service4',
        ['diagnose', 'sys', 'sdwan', 'service4', named('rest', 'Service rule ID.', 'system sdwan service')],
        'List the IPv4 SD-WAN service rules.', run(['sys', 'sdwan', 'service4'])),
      this.plain('diagnose sys sdwan service6',
        ['diagnose', 'sys', 'sdwan', 'service6'], 'List the IPv6 SD-WAN service rules.',
        () => this.deps.diagnose(['sys', 'sdwan', 'service6'])),
      this.plain('diagnose sys sdwan neighbor',
        ['diagnose', 'sys', 'sdwan', 'neighbor'], 'SD-WAN neighbor.',
        () => this.deps.diagnose(['sys', 'sdwan', 'neighbor'])),
      this.plain('diagnose sys sdwan sla-log',
        ['diagnose', 'sys', 'sdwan', 'sla-log'], 'SD-WAN SLA log.',
        () => this.deps.diagnose(['sys', 'sdwan', 'sla-log'])),
      this.plain('diagnose sys ha status', ['diagnose', 'sys', 'ha', 'status'],
        'Show the cluster state.', () => this.deps.diagnose(['sys', 'ha', 'status'])),
      this.plain('diagnose sys ha checksum show',
        ['diagnose', 'sys', 'ha', 'checksum', 'show'],
        'Compare the members configuration checksums.',
        () => this.deps.diagnose(['sys', 'ha', 'checksum', 'show'])),
      this.plain('diagnose sys ha checksum cluster',
        ['diagnose', 'sys', 'ha', 'checksum', 'cluster'],
        'Compare the configuration checksums of every cluster member.',
        () => this.deps.diagnose(['sys', 'ha', 'checksum', 'cluster'])),
      this.plain('diagnose sys ha reset-uptime',
        ['diagnose', 'sys', 'ha', 'reset-uptime'],
        'Reset this member cluster uptime, so the peer wins the next election.',
        () => this.deps.diagnose(['sys', 'ha', 'reset-uptime'])),
      this.plain('diagnose sys ha pingsvr-secondary-force-reset',
        ['diagnose', 'sys', 'ha', 'pingsvr-secondary-force-reset'],
        'Reset the remote IP monitoring penalty of this unit.',
        () => this.deps.diagnose(['sys', 'ha', 'pingsvr-secondary-force-reset'])),
      {
        ...this.withArgument('execute ha synchronize',
          ['execute', 'ha', 'synchronize', keywords('rest', '`start` or `stop`.', synchronizeWords())],
          'Start or stop a configuration synchronisation.',
          run2(['ha', 'synchronize'])),
        reachableWhen: () => this.deps.haClustered?.() ?? true,
      },
      {
        ...this.withArgument('execute ha failover',
          ['execute', 'ha', 'failover', keywords('rest', '`set`, `unset` or `status`.', haFailoverWords())],
          'Force a failover, end it, or show whether it is forced.',
          run2(['ha', 'failover'])),
        reachableWhen: () => this.deps.haClustered?.() ?? true,
      },
      {
        ...this.withArgument('execute ha manage',
          ['execute', 'ha', 'manage', rest('rest', 'Cluster member index.')],
          'Open the CLI of another cluster member.',
          run2(['ha', 'manage'])),
        reachableWhen: () => this.deps.haClustered?.() ?? true,
      },
      this.plain('diagnose debug reset', ['diagnose', 'debug', 'reset'],
        'Reset the debug settings.', () => this.deps.diagnose(['debug', 'reset'])),
      this.plain('diagnose debug enable', ['diagnose', 'debug', 'enable'],
        'Enable debug output.', () => this.deps.diagnose(['debug', 'enable'])),
      this.plain('diagnose debug disable', ['diagnose', 'debug', 'disable'],
        'Disable debug output.', () => this.deps.diagnose(['debug', 'disable'])),
      this.plain('diagnose debug application show', ['diagnose', 'debug', 'application'],
        'Show the debug levels of the daemons.', () => this.deps.diagnose(['debug', 'application'])),
      this.withArgument('diagnose debug application',
        ['diagnose', 'debug', 'application', keywords('rest', '`<daemon> <level>`, e.g. `dhcps -1`.', debugApplicationWords())],
        'Set the debug level of a daemon.', run(['debug', 'application'])),
      this.withArgument('diagnose debug console',
        ['diagnose', 'debug', 'console', keywords('rest', '`timestamp enable|disable`.', debugConsoleWords())],
        'Set the debug console options.', run(['debug', 'console'])),
      this.withArgument('diagnose debug flow filter',
        ['diagnose', 'debug', 'flow', 'filter', keywords('rest', 'Filter criterion.', flowFilterWords())],
        'Set the flow trace filter.', run(['debug', 'flow', 'filter'])),
      this.withArgument('diagnose debug flow trace',
        ['diagnose', 'debug', 'flow', 'trace', keywords('rest', '`start <count>` or `stop`.', flowTraceWords())],
        'Start or stop the flow trace.', run(['debug', 'flow', 'trace'])),
      this.withArgument('diagnose debug flow show',
        ['diagnose', 'debug', 'flow', 'show', { ...keywords('rest', 'Display option.', flowShowWords()), optional: true }],
        'Choose what the flow trace displays.', run(['debug', 'flow', 'show'])),
      this.withArgument('diagnose firewall iprope list',
        ['diagnose', 'firewall', 'iprope', 'list', keywords('rest', 'Policy group.', ipropeListWords())],
        'List the compiled policies.', run(['firewall', 'iprope', 'list'])),
      this.withArgument('diagnose firewall iprope show',
        ['diagnose', 'firewall', 'iprope', 'show', keywords('rest', '<group> <index>', ipropeGroupWords())],
        'Show one compiled policy.', run(['firewall', 'iprope', 'show'])),
      this.plain('diagnose vpn tunnel list',
        ['diagnose', 'vpn', 'tunnel', 'list'],
        'List the IPsec tunnels and their security associations.',
        () => this.deps.diagnose(['vpn', 'tunnel', 'list'])),
      this.withArgument('diagnose vpn tunnel up',
        ['diagnose', 'vpn', 'tunnel', 'up', named('rest', 'Tunnel name.', 'vpn ipsec phase1-interface')],
        'Bring one IPsec tunnel up.', run(['vpn', 'tunnel', 'up'])),
      this.withArgument('diagnose vpn tunnel down',
        ['diagnose', 'vpn', 'tunnel', 'down', named('rest', 'Tunnel name.', 'vpn ipsec phase1-interface')],
        'Shut one IPsec tunnel down.', run(['vpn', 'tunnel', 'down'])),
      this.withArgument('diagnose vpn tunnel list name',
        ['diagnose', 'vpn', 'tunnel', 'list', 'name', named('rest', 'Tunnel name.', 'vpn ipsec phase1-interface')],
        'List one IPsec tunnel and its security associations.', run(['vpn', 'tunnel', 'list', 'name'])),
      this.withArgument('diagnose vpn tunnel flush',
        ['diagnose', 'vpn', 'tunnel', 'flush', { ...named('rest', 'Tunnel name.', 'vpn ipsec phase1-interface'), optional: true }],
        'Flush every IPsec security association.',
        run(['vpn', 'tunnel', 'flush'])),
      this.plain('diagnose vpn ssl list',
        ['diagnose', 'vpn', 'ssl', 'list'],
        'List the current connections.',
        () => this.deps.diagnose(['vpn', 'ssl', 'list'])),
      this.plain('diagnose vpn ssl user-session',
        ['diagnose', 'vpn', 'ssl', 'user-session'],
        'List the user sessions.',
        () => this.deps.diagnose(['vpn', 'ssl', 'user-session'])),
      this.plain('diagnose vpn ssl info', ['diagnose', 'vpn', 'ssl', 'info'],
        'SSL-VPN information.', () => this.deps.diagnose(['vpn', 'ssl', 'info'])),
      this.plain('diagnose vpn ssl mux-stat', ['diagnose', 'vpn', 'ssl', 'mux-stat'],
        'Show mux statistics.', () => this.deps.diagnose(['vpn', 'ssl', 'mux-stat'])),
      this.plain('diagnose vpn ssl statistics',
        ['diagnose', 'vpn', 'ssl', 'statistics'],
        'Show the SSL-VPN statistics.',
        () => this.deps.diagnose(['vpn', 'ssl', 'statistics'])),
      this.plain('diagnose vpn ike status', ['diagnose', 'vpn', 'ike', 'status'],
        'Show the IKE and IPsec security association counters.',
        () => this.deps.diagnose(['vpn', 'ike', 'status'])),
      this.plain('diagnose vpn ike counts', ['diagnose', 'vpn', 'ike', 'counts'],
        'Show the IKE counters.', () => this.deps.diagnose(['vpn', 'ike', 'counts'])),
      this.plain('diagnose vpn ike config list', ['diagnose', 'vpn', 'ike', 'config', 'list'],
        'List the IKE configuration.', () => this.deps.diagnose(['vpn', 'ike', 'config', 'list'])),
      this.plain('diagnose vpn ike log filter', ['diagnose', 'vpn', 'ike', 'log', 'filter'],
        'Show the IKE log filter.', () => this.deps.diagnose(['vpn', 'ike', 'log', 'filter'])),
      this.plain('diagnose vpn ike gateway list',
        ['diagnose', 'vpn', 'ike', 'gateway', 'list'],
        'List the IKE gateways.',
        () => this.deps.diagnose(['vpn', 'ike', 'gateway', 'list'])),
      this.withArgument('diagnose vpn ike gateway list name',
        ['diagnose', 'vpn', 'ike', 'gateway', 'list', 'name', named('rest', 'Gateway name.', 'vpn ipsec phase1-interface')],
        'List one IKE gateway.', run(['vpn', 'ike', 'gateway', 'list', 'name'])),
      this.withArgument('diagnose vpn ike gateway clear',
        ['diagnose', 'vpn', 'ike', 'gateway', 'clear', { ...keywords('rest', 'name <gateway>', gatewayClearWords()), optional: true }],
        'Clear one IKE gateway and renegotiate it.',
        run(['vpn', 'ike', 'gateway', 'clear'])),
      this.plain('diagnose vpn ike gateway flush',
        ['diagnose', 'vpn', 'ike', 'gateway', 'flush'],
        'Clear every IKE gateway.',
        () => this.deps.diagnose(['vpn', 'ike', 'gateway', 'flush'])),
      this.plain('diagnose firewall auth list',
        ['diagnose', 'firewall', 'auth', 'list'],
        'List the authenticated users.',
        () => this.deps.diagnose(['firewall', 'auth', 'list'])),
      this.plain('diagnose firewall auth clear',
        ['diagnose', 'firewall', 'auth', 'clear'],
        'De-authenticate every user.',
        () => this.deps.diagnose(['firewall', 'auth', 'clear'])),
      this.plain('diagnose firewall auth filter show', ['diagnose', 'firewall', 'auth', 'filter'],
        'Show the filter applied to the authenticated-user list.',
        () => this.deps.diagnose(['firewall', 'auth', 'filter'])),
      this.withArgument('diagnose firewall auth filter',
        ['diagnose', 'firewall', 'auth', 'filter', keywords('rest', 'Filter criterion.', authFilterWords())],
        'Restrict what the authenticated-user list shows.',
        run(['firewall', 'auth', 'filter'])),
      ...(offeredIn(SNIFFER_SCOPE, this.where()) ? [this.withArgument('diagnose sniffer packet',
        ['diagnose', 'sniffer', 'packet', named('rest', '<interface> <filter> [verbose] [count]', 'system interface', [{ keyword: 'any', description: 'Every interface.' }])],
        'Capture packets on an interface.', run(['sniffer', 'packet']))] : []),
    ];
  }

  private tableSpecs(table: FortiTable): CommandSpec[] {
    const spec = table.spec;
    const keys: readonly EnumValue[] = table.keys().map(k => ({
      keyword: k, description: existingEntryHelp(k),
    }));
    const keyArgument: ArgumentSpec = {
      name: 'key',
      type: 'WORD',
      description: spec.keyType === 'integer' ? 'Entry ID.' : 'Entry name.',
    };

    const verbs = spec.verbs;
    const out: CommandSpec[] = [
      this.withArgument('edit', ['edit', { ...keyArgument, alternatives: keys }],
        'Add/edit a table value.', (_s, args) => this.deps.nav.edit(args.key)),
      ...(verbs?.delete === false ? [] : [this.withArgument('delete', ['delete', { ...keyArgument, alternatives: keys }],
        'Delete a table value.', (_s, args) => this.deps.nav.delete(args.key))]),
      this.plain('purge', ['purge'], 'Purge all the table entries.',
        () => this.deps.nav.purge()),
      this.plain('end', ['end'], 'End and save.', () => this.deps.nav.end()),
      this.plain('abort', ['abort'], 'Exit without saving.', () => this.deps.nav.abort()),
    ];

    if (verbs?.clone !== false) {
      out.push(this.withArgument('clone', ['clone',
        { ...keyArgument, name: 'from', alternatives: keys }, 'to',
        { ...keyArgument, name: 'to' }],
        'Clone an object instance.',
        (_s, args) => this.deps.nav.clone([args.from, 'to', args.to])));
    }
    if (verbs?.rename !== false) {
      out.push(this.withArgument('rename', ['rename',
        { ...keyArgument, name: 'from', alternatives: keys }, 'to',
        { ...keyArgument, name: 'to' }],
        'Rename a table value.',
        (_s, args) => this.deps.nav.rename([args.from, 'to', args.to])));
    }

    if (verbs?.move === undefined ? spec.ordered : verbs.move) {
      out.push(this.withArgument('move', ['move',
        { ...keyArgument, name: 'from', alternatives: keys },
        {
          name: 'position', type: 'ENUM', description: 'Placement.',
          values: [
            { keyword: 'before', description: 'Place before the target.' },
            { keyword: 'after', description: 'Place after the target.' },
          ],
        },
        { ...keyArgument, name: 'to', alternatives: keys }],
        'Move an object instance.',
        (_s, args) => this.deps.nav.move([args.from, args.position, args.to])));
    }

    out.push(...this.viewSpecs());
    return out;
  }

  private objectSpecs(object: FortiObject): CommandSpec[] {
    const out: CommandSpec[] = [
      this.plain('next', ['next'], 'Save and exit the object.', () => this.deps.nav.next()),
      this.plain('end', ['end'], 'End and save.', () => this.deps.nav.end()),
      this.plain('abort', ['abort'], 'Exit without saving.', () => this.deps.nav.abort()),
    ];

    const writable = this.verdict(object.spec, 'write') === 'run';
    for (const attribute of object.availableAttributes()) {
      if (attribute.readOnly) continue;
      if (!writable) continue;
      out.push(...this.attributeSpecs(attribute));
    }

    const available = object.availableAttributes();
    for (const attribute of object.spec.attributes) {
      if (attribute.readOnly || !writable || object.isAvailable(attribute)) continue;
      if (available.some(other => other.name.startsWith(attribute.name))) continue;
      out.push({
        ...this.withArgument(`set ${attribute.name}`,
          ['set', attribute.name, { name: 'value', type: 'REST', description: attribute.help, optional: true }],
          attribute.help,
          (_session, args) => FortiMessages.parseError(
            attribute.hiddenErrorAt === 'value' ? unquote((args.value ?? attribute.name).split(/\s+/)[0]) : attribute.name,
            `\`${attribute.name}\` does not apply in the current configuration of this object.`)),
        hidden: true,
      });
      out.push({
        ...this.plain(`unset ${attribute.name}`, ['unset', attribute.name], attribute.help,
          () => FortiMessages.parseError(attribute.name,
            `\`${attribute.name}\` does not apply in the current configuration of this object.`)),
        hidden: true,
      });
    }

    for (const name of object.childNames()) {
      const child = object.childSpec(name);
      if (!child) continue;
      if (child.keyOnConfigLine === true) {
        out.push(this.withArgument(`config ${name}`, ['config', name, {
          name: 'key', type: 'WORD', description: 'Entry name.',
          alternatives: (child.predefined ?? []).map(key => ({ keyword: key, description: child.help })),
        }], child.help, (_session, args) => this.deps.nav.descend([name, unquote(args.key ?? '')])));
        continue;
      }
      out.push(this.plain(`config ${name}`, ['config', name], child.help,
        () => this.deps.nav.descend([name])));
    }

    if (object.spec.scopeOnly) out.push(...this.branchSpecs(), ...this.operationSpecs());

    out.push(...this.viewSpecs());
    return out;
  }

  private attributeSpecs(attribute: FortiAttributeSpec): CommandSpec[] {
    const value = this.valueArgument(attribute);
    const veil = (spec: CommandSpec): CommandSpec =>
      attribute.hidden === true ? { ...spec, hidden: true } : spec;
    const out: CommandSpec[] = [
      this.withArgument(`set ${attribute.name}`, ['set', attribute.name, ...value],
        attribute.help,
        (_s, args) => this.deps.nav.set(attribute.name, collect(value, args))),
      this.plain(`unset ${attribute.name}`, ['unset', attribute.name], attribute.help,
        () => this.deps.nav.unset(attribute.name)),
    ];

    if (!attribute.multiValue) return out.map(veil);

    for (const verb of VALUE_LIST_VERBS.slice(1)) {
      out.push(this.withArgument(`${verb} ${attribute.name}`,
        [verb, attribute.name, ...value], attribute.help,
        (_s, args) => this.deps.nav[verb](attribute.name, collect(value, args))));
    }
    return out.map(veil);
  }

  private valueArgument(attribute: FortiAttributeSpec): ArgumentSpec[] {
    if (attribute.unimplemented) {
      return [{ name: 'value', type: 'REST', description: attribute.help }];
    }
    if (attribute.multiValue) {
      const alternatives = attribute.referenceTo
        ? this.deps.candidatesFor(attribute.referenceTo)
        : undefined;
      return [{
        ...attribute.parts[0], name: 'value', type: 'REST',
        alternatives: alternatives && alternatives.length > 0 ? alternatives : undefined,
        namesMayContainSpaces: attribute.referenceTo !== undefined,
      }];
    }
    if (attribute.referenceTo) {
      const alternatives = this.deps.candidatesFor(attribute.referenceTo);
      return [{
        ...attribute.parts[0],
        alternatives: alternatives.length > 0 ? alternatives : undefined,
        namesMayContainSpaces: true,
      }];
    }
    const completed = attribute.parts.length - (attribute.completesWith?.length ?? 0);
    return attribute.parts.map((part, index) => (index >= completed ? { ...part, optional: true } : part));
  }

  private viewSpecs(): CommandSpec[] {
    const branches = this.branchAlternatives();
    return [
      this.withArgument('show', ['show',
        {
          name: 'path', type: 'REST', optional: true, leadingOnly: true,
          description: 'Configuration path.', alternatives: branches,
        }],
        'Show configuration.',
        (_s, args) => this.deps.view(words(args.path), false)),
      this.withArgument('get', ['get',
        {
          name: 'path', type: 'REST', optional: true, leadingOnly: true,
          description: 'Object path.', alternatives: branches,
        }],
        'Get dynamic and system information.',
        (_s, args) => this.deps.inspect(words(args.path))),
    ];
  }

  private branchAlternatives(): EnumValue[] {
    const seen = new Map<string, string>();
    for (const path of this.deps.tree.specPaths()) {
      const head = path[0];
      if (head === undefined || seen.has(head)) continue;
      const spec = this.deps.tree.spec(path);
      if (!spec || this.verdict(spec, 'read') === 'absent') continue;
      seen.set(head, branchHelp(path.length === 1 ? spec : undefined, head));
    }
    return [...seen.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([keyword, description]) => ({ keyword, description }));
  }

  private plain(
    id: string, path: readonly string[], description: string, run: () => string,
  ): CommandSpec {
    return { id, path, description, modes: MODE, minPrivilege: 0, run: () => run() };
  }

  private withArgument(
    id: string,
    path: readonly (string | ArgumentSpec)[],
    description: string,
    run: (session: CliSession, args: Readonly<Record<string, string>>) => string,
  ): CommandSpec {
    return { id, path, description, modes: MODE, minPrivilege: 0, run };
  }
}

function words(raw: string | undefined): string[] {
  return tokenize(raw ?? '', FORTI_TOKENS);
}

function collect(
  parts: readonly ArgumentSpec[], args: Readonly<Record<string, string>>,
): string[] {
  if (parts.length === 1 && parts[0].type === 'REST') return words(args[parts[0].name]);
  return parts.map(part => args[part.name]).filter(v => v !== undefined);
}

export function valueAccepted(part: ArgumentSpec, token: string): boolean {
  return argumentAccepts(part, token);
}

export function tableHelp(spec: FortiTableSpec): string {
  return spec.help;
}
