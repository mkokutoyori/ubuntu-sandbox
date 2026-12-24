import { installedVersionIn } from '../../packages/PackageState';
import { emit, outputOf, type ToolOutput } from '../../kerberos/Krb5ToolOutput';
import { formatDnsServerWord, parseDnsServerWord } from '../../net/DnsServerWord';
import { dnsNameIsValid } from '../../net/ResolvedConfig';
import { STUB_ADDRESS, type ResolvedLinkConfig } from '../../net/ResolvedService';
import { parseBoolean } from '../../systemd/ConfigFiles';
import { renderTable, type TableCell } from '../../systemd/SystemdTable';
import { systemdVersionText } from '../../systemd/SystemdVersion';
import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { commandResultOf, completeLinesResultOf } from '../ToolOutputShape';
import { readResolvectlArguments, type ResolvectlSettings } from './resolvectl/ResolvectlArguments';
import { LINK_SETTERS, settingAction, settingFailure } from './resolvectl/ResolvectlAuthorization';
import { polkitRefusal } from '../../systemd/BusError';
import { nativeHelp } from './resolvectl/ResolvectlHelp';
import { isLoopback, linkNamed, type ResolvectlRun } from './resolvectl/ResolvectlHost';
import { runOpenpgp, runQuery, runService, runTlsa } from './resolvectl/ResolvectlQuery';
import { printLink, printSetting, printSettingEverywhere, printStatus, type StatusMode } from './resolvectl/ResolvectlStatus';

const UNIT = 'systemd-resolved';
const BUS_ALIAS = 'dbus-org.freedesktop.resolve1.service';
const BUS_ALIAS_PATH = `/etc/systemd/system/${BUS_ALIAS}`;
const UNUSABLE_SERVERS: ReadonlySet<string> = new Set(['0.0.0.0', '::', STUB_ADDRESS]);

interface VerbShape {
  readonly least: number;
  readonly most: number;
}

const ANY = Number.POSITIVE_INFINITY;
const VERBS: Readonly<Record<string, VerbShape>> = {
  help: { least: 0, most: ANY }, status: { least: 0, most: ANY }, query: { least: 1, most: ANY }, service: { least: 1, most: 3 },
  openpgp: { least: 1, most: ANY }, tlsa: { least: 1, most: ANY }, statistics: { least: 0, most: 0 }, 'reset-statistics': { least: 0, most: 0 },
  'flush-caches': { least: 0, most: 0 }, 'reset-server-features': { least: 0, most: 0 }, dns: { least: 0, most: ANY }, domain: { least: 0, most: ANY },
  'default-route': { least: 0, most: 2 }, llmnr: { least: 0, most: 2 }, mdns: { least: 0, most: 2 }, dnsovertls: { least: 0, most: 2 },
  dnssec: { least: 0, most: 2 }, nta: { least: 0, most: ANY }, revert: { least: 0, most: 1 }, 'log-level': { least: 0, most: 1 },
};
const LOG_LEVELS: ReadonlySet<string> = new Set(['emerg', 'alert', 'crit', 'err', 'warning', 'notice', 'info', 'debug']);

const say = (run: ResolvectlRun, message: string): false => {
  emit(run.out, 'stderr', `${message}\n`);
  return false;
};

function journal({ ctx }: ResolvectlRun, message: string): void {
  ctx.executor.logMgr.logAt('daemon.info', UNIT, message, ctx.executor.serviceMgr.status(UNIT)?.mainPid ?? 0);
}

function unreachable({ ctx }: ResolvectlRun): string | null {
  const { serviceMgr, vfs } = ctx.executor;
  if (serviceMgr.isActive(UNIT)) return null;
  if (!vfs.exists(BUS_ALIAS_PATH)) return `Unit ${BUS_ALIAS} not found.`;
  const started = serviceMgr.start(UNIT);
  return started.ok ? null : started.error ?? `Unit ${BUS_ALIAS} failed.`;
}

function booleanOr<T extends string>(value: string, extra: T): 'yes' | 'no' | T | null {
  if (value === extra) return extra;
  const parsed = parseBoolean(value);
  return parsed === null ? null : parsed ? 'yes' : 'no';
}

type Change = { readonly journal: string | null; readonly apply: (link: ResolvedLinkConfig) => void } | { readonly refusal: string } | { readonly failure: string };

function serversChange(run: ResolvectlRun, link: string, words: readonly string[]): Change {
  const servers: string[] = [];
  for (const word of words.length === 1 && words[0] === '' ? [] : words) {
    const parsed = parseDnsServerWord(word);
    if (parsed === null) return { failure: `Failed to parse DNS server address: ${word}` };
    if (parsed.interfaceName !== null && linkNamed(run.ctx, parsed.interfaceName) !== link) {
      const other = linkNamed(run.ctx, parsed.interfaceName);
      return { failure: other === null ? `Failed to parse DNS server address: ${word}` : `Invalid ifindex: ${run.ctx.net.getIfIndex(other)}` };
    }
    if (UNUSABLE_SERVERS.has(parsed.address)) return { refusal: 'Invalid DNS server address' };
    const text = formatDnsServerWord({ ...parsed, interfaceName: null });
    if (!servers.includes(text)) servers.push(text);
  }
  return {
    journal: servers.length === 0 ? 'Bus client reset DNS server list.' : `Bus client set DNS server list to: ${servers.join(', ')}`,
    apply: (config) => { config.dnsServers = servers; },
  };
}

function domainsChange(words: readonly string[]): Change {
  const domains: string[] = [];
  for (const word of words.length === 1 && words[0] === '' ? [] : words) {
    const routeOnly = word.startsWith('~');
    const domain = routeOnly ? word.slice(1) : word;
    if (!dnsNameIsValid(domain)) return { failure: `Domain not valid: ${domain}` };
    if (domain === '.' && !routeOnly) return { refusal: 'Root domain is not suitable as search domain' };
    domains.push(word);
  }
  return {
    journal: domains.length === 0 ? 'Bus client reset search domain list.' : `Bus client set search domain list to: ${domains.join(', ')}`,
    apply: (config) => { config.domains = domains; },
  };
}

function trustAnchorsChange(words: readonly string[]): Change {
  const names = words.length === 1 && words[0] === '' ? [] : [...words];
  const invalid = names.find((name) => !dnsNameIsValid(name));
  if (invalid !== undefined) return { failure: `Domain not valid: ${invalid}` };
  return {
    journal: names.length === 0 ? 'Bus client reset NTA list.' : `Bus client set NTA list to: ${names.join(', ')}`,
    apply: (config) => { config.negativeTrustAnchors = names; },
  };
}

function changeOf(run: ResolvectlRun, verb: string, link: string, words: readonly string[]): Change {
  const [value] = words;
  const setting = (name: string, chosen: string | null, whenEmpty: string, apply: (config: ResolvedLinkConfig) => void): Change => (
    chosen === null && value !== '' ? { refusal: `Invalid ${name} setting: ${value}` } : { journal: `Bus client set ${name} setting: ${chosen ?? whenEmpty}`, apply });
  switch (verb) {
    case 'dns': return serversChange(run, link, words);
    case 'domain': return domainsChange(words);
    case 'nta': return trustAnchorsChange(words);
    case 'default-route': {
      const enabled = parseBoolean(value);
      return enabled === null ? { failure: `Failed to parse boolean argument: ${value}` } : {
        journal: `Bus client set default route setting: ${enabled ? 'yes' : 'no'}`, apply: (config) => { config.defaultRoute = enabled; },
      };
    }
    case 'llmnr': {
      const mode = booleanOr(value, 'resolve');
      return setting('LLMNR', mode, 'yes', (config) => { config.llmnr = mode; });
    }
    case 'mdns': {
      const mode = booleanOr(value, 'resolve');
      return setting('MulticastDNS', mode, 'no', (config) => { config.mdns = mode; });
    }
    case 'dnsovertls': {
      const mode = booleanOr(value, 'opportunistic');
      return setting('DNSOverTLS', mode, 'n/a', (config) => { config.dnsOverTls = mode; });
    }
    default: {
      const mode = booleanOr(value, 'allow-downgrade');
      return setting('DNSSEC', mode, 'n/a', (config) => { config.dnssec = mode; });
    }
  }
}

function linkOperand(run: ResolvectlRun, word: string | undefined): string | null | undefined {
  if (word === undefined) return run.settings.link;
  const link = linkNamed(run.ctx, word);
  if (link === null) say(run, `Failed to resolve interface "${word}": No such device`);
  else if (run.settings.link !== null && run.settings.link !== link) say(run, 'Specified multiple different interfaces. Refusing.');
  else return link;
  return undefined;
}

function settle(run: ResolvectlRun): true {
  run.ctx.net.publishResolvedState();
  run.ctx.net.syncLinkLocalResponders();
  return true;
}

function runLinkVerb(run: ResolvectlRun, verb: string, operands: readonly string[]): boolean {
  const link = linkOperand(run, operands[0]);
  if (link === undefined) return false;
  if (link === null) {
    printSettingEverywhere(run, verb as StatusMode);
    return true;
  }
  if (operands.length < 2) {
    printSetting(run, verb as StatusMode, link);
    return true;
  }
  const change = changeOf(run, verb, link, operands.slice(1));
  if ('failure' in change) return say(run, change.failure);
  const refusal = isLoopback(link) ? `Link ${link} is loopback device.` : 'refusal' in change ? change.refusal : null;
  if (refusal !== null || 'refusal' in change) return say(run, settingFailure(verb, refusal!));
  const unauthorized = polkitRefusal(run.ctx.executor.askPolkit(settingAction(verb), true));
  if (unauthorized !== null) return say(run, settingFailure(verb, unauthorized.message));
  if (run.ctx.executor.rehearsesPolkit) return true;
  change.apply(run.service.linkConfig(link));
  if (change.journal !== null) journal(run, `${link}: ${change.journal}`);
  return settle(run);
}

function revert(run: ResolvectlRun, operands: readonly string[]): boolean {
  const link = linkOperand(run, operands[0]);
  if (link === undefined) return false;
  if (link === null) return say(run, 'Interface argument required.');
  if (isLoopback(link)) return say(run, settingFailure('revert', `Link ${link} is loopback device.`));
  const unauthorized = polkitRefusal(run.ctx.executor.askPolkit(settingAction('revert'), true));
  if (unauthorized !== null) return say(run, settingFailure('revert', unauthorized.message));
  if (run.ctx.executor.rehearsesPolkit) return true;
  run.ctx.net.revertResolverLink(link);
  return settle(run);
}

function status(run: ResolvectlRun, operands: readonly string[]): boolean {
  if (operands.length === 0) {
    printStatus(run);
    return true;
  }
  let printed = false;
  for (const word of operands) {
    const link = linkNamed(run.ctx, word);
    if (link === null) {
      say(run, `Failed to resolve interface "${word}", ignoring: No such device`);
      continue;
    }
    printLink(run, link, printed);
    printed = true;
  }
  return true;
}

function statistics(run: ResolvectlRun): boolean {
  const { service, palette } = run;
  const counted = service.statistics();
  const supported = service.getGlobal().dnssec !== 'no';
  const title = (text: string): TableCell[] => [{ kind: 'text', value: text, color: palette.highlight }, { kind: 'text', value: '' }];
  const count = (text: string, value: number): TableCell[] => [{ kind: 'text', value: text }, { kind: 'uid', value }];
  const sections: ReadonlyArray<readonly [string, ReadonlyArray<readonly [string, number]>]> = [
    ['Transactions', [['Current Transactions:', 0], ['Total Transactions:', counted.transactions]]],
    ['Cache', [['Current Cache Size:', counted.currentCacheSize], ['Cache Hits:', counted.cacheHits], ['Cache Misses:', counted.cacheMisses]]],
    ['DNSSEC Verdicts', [
      ['Secure:', counted.secureTransactions], ['Insecure:', counted.insecureTransactions], ['Bogus:', counted.bogusTransactions],
      ['Indeterminate:', counted.indeterminateTransactions],
    ]],
  ];
  const width = Math.max(...sections.flatMap(([, rows]) => rows.map(([label]) => label.length)));
  const rows = sections.flatMap(([name, entries], index) => [
    ...(index === 0 ? [] : [[{ kind: 'text', value: '' }, { kind: 'text', value: '' }] as TableCell[]]),
    title(name), ...entries.map(([label, value]) => count(label.padStart(width), value)),
  ]);
  emit(run.out, 'stdout', `DNSSEC supported by current servers: ${palette.highlight}${supported ? 'yes' : 'no'}${palette.normal}\n\n`);
  emit(run.out, 'stdout', renderTable([{ header: 'key', align: 'left' }, { header: 'value', align: 'left' }], rows, false, palette));
  return true;
}

function logLevel(run: ResolvectlRun, wanted: string | undefined): boolean {
  if (wanted === undefined) {
    emit(run.out, 'stdout', `${run.service.logLevel}\n`);
    return true;
  }
  if (!LOG_LEVELS.has(wanted)) return say(run, `Failed to set log level: Invalid log level '${wanted}'`);
  if (run.ctx.executor.userMgr.currentUid !== 0) return say(run, 'Failed to set log level: Access denied');
  journal(run, `Setting log level to ${wanted}.`);
  run.service.logLevel = wanted;
  return true;
}

async function dispatch(run: ResolvectlRun, call: readonly string[]): Promise<boolean> {
  const [name, ...operands] = call;
  const verb = name ?? 'status';
  const shape = Object.prototype.hasOwnProperty.call(VERBS, verb) ? VERBS[verb] : undefined;
  if (shape === undefined) return say(run, `Unknown command verb ${verb}.`);
  if (operands.length < shape.least) return say(run, 'Too few arguments.');
  if (operands.length > shape.most) return say(run, 'Too many arguments.');
  if (verb === 'help') {
    emit(run.out, 'stdout', nativeHelp('resolvectl', run.palette));
    return true;
  }
  const absent = unreachable(run);
  if (absent !== null) return say(run, `${absencePrefix(verb, operands)}: ${absent}`);
  switch (verb) {
    case 'status': return status(run, operands);
    case 'query': return runQuery(run, operands);
    case 'service': return runService(run, operands);
    case 'openpgp': return runOpenpgp(run, operands);
    case 'tlsa': return runTlsa(run, operands);
    case 'statistics': return statistics(run);
    case 'reset-statistics':
      run.service.resetStatistics();
      return true;
    case 'flush-caches':
      run.service.flushCaches();
      journal(run, 'Flushed all caches.');
      return true;
    case 'reset-server-features':
      run.service.resetServerFeatures();
      journal(run, 'Resetting learnt feature levels on all servers.');
      return true;
    case 'revert': return revert(run, operands);
    case 'log-level': return logLevel(run, operands[0]);
    default: return runLinkVerb(run, verb, operands);
  }
}

function absencePrefix(verb: string, operands: readonly string[]): string {
  switch (verb) {
    case 'query': return `${operands[0]}: resolve call failed`;
    case 'service': return 'Resolve call failed';
    case 'statistics': return 'Failed to get DNSSEC supported state';
    case 'reset-statistics': return 'Failed to reset statistics';
    case 'flush-caches': return 'Failed to flush caches';
    case 'reset-server-features': return 'Failed to reset server features';
    case 'log-level': return operands.length === 0 ? 'Failed to get log level' : 'Failed to set log level';
    case 'revert': return 'Failed to revert interface configuration';
    default: return verb in LINK_SETTERS && operands.length > 1 ? settingFailure(verb, '').replace(/: $/, '') : 'Failed to get global data';
  }
}

async function execute(ctx: LinuxCommandContext, args: readonly string[]): Promise<ToolOutput> {
  const out = outputOf();
  const palette = ctx.executor.systemdPalette(ctx.outputPiped);
  const onTerminal = ctx.outputPiped !== true && ctx.executor.terminalName() !== null;
  const program = ctx.invokedAs ?? 'resolvectl';
  const invocation = readResolvectlArguments(args, { program, palette, onTerminal, linkExists: (name) => linkNamed(ctx, name) !== null });
  if (invocation.kind === 'print') emit(out, 'stdout', invocation.text);
  else if (invocation.kind === 'version') emit(out, 'stdout', `${systemdVersionText(installedVersionIn(ctx.executor.vfs, 'systemd'))}\n`);
  else if (invocation.kind === 'fail') {
    emit(out, 'stderr', `${invocation.message}\n`);
    out.exitCode = 1;
  } else {
    const settings: ResolvectlSettings = invocation.settings;
    const run: ResolvectlRun = { ctx, service: ctx.net.getResolvedService(), settings, palette, out, onTerminal };
    for (const call of invocation.calls) {
      if (await dispatch(run, call)) continue;
      out.exitCode = 1;
      break;
    }
  }
  return out;
}

export const resolvectlCommand: LinuxCommand = {
  name: 'resolvectl',
  aliases: ['systemd-resolve'],
  package: 'systemd',
  needsNetworkContext: true,
  ownsHelpOption: true,
  manSection: 1,
  usage: 'resolvectl [OPTIONS...] COMMAND ...',
  help: 'resolvectl - Resolve domain names, IPV4 and IPv6 addresses, DNS resource records, and services; introspect and reconfigure the DNS resolver',
  rehearseForPolkit: (ctx, args) => (args.some((word) => word === 'revert' || word in LINK_SETTERS) ? execute(ctx, args) : undefined),
  run: async (ctx, args) => commandResultOf(await execute(ctx, args)).interleaved,
  runWithStatus: async (ctx, args) => completeLinesResultOf(await execute(ctx, args)),
};
