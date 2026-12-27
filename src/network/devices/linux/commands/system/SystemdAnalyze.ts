import { strerror } from '@/network/core/Errno';
import { renderVerticalTable } from '../../systemd/SystemdTable';
import { nextCalendarElapse, normalizeCalendar, parseCalendar } from '../../systemd/CalendarSpec';
import { safeAtoi } from '../../systemd/SafeNumbers';
import { fullUnitName, unitSuffix } from '../../systemd/DependencyGraph';
import { securityDetails, securityOverview } from '../../systemd/SecurityAnalysis';
import { BootAnalysis } from '../../systemd/analyze/BootAnalysis';
import { listUnitFileMap } from '../../systemd/analyze/UnitFileMap';
import { kernelHostname } from '../../KernelHostname';
import { hostnamedOf } from '../../hostnamed/LinuxHostnamedPlatform';
import { catConfig } from '../../systemd/analyze/CatConfig';
import { analyzeHelp } from '../../systemd/analyze/AnalyzeHelp';
import { listCapabilities, listExitStatuses, listSyscallFilters, listUnitPaths, type AnalyzeOutcome } from '../../systemd/analyze/AnalyzeListings';
import { dependencyDot, type GraphedDependencies } from '../../systemd/analyze/DependencyDot';
import { verifyUnits, type VerificationHost } from '../../systemd/analyze/VerifyUnits';
import { parseBoolean } from '../../systemd/ConfigFiles';
import { verifyConditions } from '../../systemd/analyze/VerifyConditions';
import { callerConditionHost } from '../../systemd/conditions/LinuxConditionHost';
import { unitNameMangle } from '../../systemd/UnitName';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import {
  formatTimespan, formatTimestamp, formatTimestampRelative, parseSec, parseTimestamp, systemdClock, USEC_PER_SEC, type SystemdClock,
  USEC_PER_MSEC,
} from '../../systemd/SystemdTime';
import { systemdVersionText } from '../../systemd/SystemdVersion';
import type { LinuxCommand } from '../LinuxCommand';

type Field = readonly [name: string, value: string];

interface AnalyzeSwitches {
  readonly dependencies: GraphedDependencies;
  readonly from: readonly string[];
  readonly to: readonly string[];
  readonly checksManual: boolean;
  readonly fuzzUsec: number;
}

interface AnalyzeOptions {
  readonly iterations: number;
  readonly baseUsec: number;
  readonly nowUsec: number;
  readonly clock: SystemdClock;
}

type Analysis = { readonly fields: readonly Field[] } | { readonly errors: readonly string[] };

const USEC_INFINITY_TEXT = '18446744073709551615';
const NOT_AVAILABLE = 'n/a';
const INVALID = strerror('EINVAL');
const EXPRESSION_KINDS: Readonly<Record<'calendar' | 'timestamp' | 'timespan', { label: string; valid: (text: string, options: AnalyzeOptions) => boolean }>> = {
  calendar: { label: 'calendar specification', valid: (text) => parseCalendar(text) !== null },
  timestamp: { label: 'timestamp', valid: (text, { nowUsec, clock }) => parseTimestamp(text, nowUsec, clock) !== null },
  timespan: { label: 'timespan', valid: (text) => parseSec(text).ok },
};

type ExpressionKind = keyof typeof EXPRESSION_KINDS;

function refused(kind: ExpressionKind, message: string, text: string, options: AnalyzeOptions): Analysis {
  const hints = Object.entries(EXPRESSION_KINDS)
    .filter(([other, { valid }]) => other !== kind && valid(text, options))
    .map(([other, { label }]) => `Hint: this expression is a valid ${label}. Use 'systemd-analyze ${other} "${text}"' instead?`);
  return { errors: [message, ...hints] };
}

function momentFields(name: string, usec: number, { clock }: AnalyzeOptions): Field[] {
  const local: Field = [name, formatTimestamp(usec, 'pretty', clock) ?? NOT_AVAILABLE];
  const inUtc = clock.local.standardAndDaylightNames().every((zone) => zone === 'UTC');
  return inUtc ? [local] : [local, ['(in UTC)', formatTimestamp(usec, 'utc', clock) ?? NOT_AVAILABLE]];
}

const fromNow = (usec: number, { nowUsec }: AnalyzeOptions): Field => ['From now', formatTimestampRelative(nowUsec, usec, false) ?? NOT_AVAILABLE];

const ANALYSES: Readonly<Record<ExpressionKind, (text: string, options: AnalyzeOptions) => Analysis>> = {
  calendar: (text, options) => {
    const spec = parseCalendar(text);
    const normalized = normalizeCalendar(text);
    if (spec === null || normalized === null) return refused('calendar', `Failed to parse calendar specification '${text}': ${INVALID}`, text, options);
    const fields: Field[] = [...(normalized === text ? [] : [['Original form', text] as const]), ['Normalized form', normalized]];
    let from = options.baseUsec;
    for (let iteration = 1; iteration <= options.iterations; iteration++) {
      const next = nextCalendarElapse(spec, new Date(from / USEC_PER_MSEC), options.clock.local.name);
      if (next === null) {
        if (iteration === 1) fields.push(['Next elapse', 'never']);
        break;
      }
      from = next.getTime() * USEC_PER_MSEC;
      fields.push(...momentFields(iteration === 1 ? 'Next elapse' : `Iter. #${iteration}`, from, options), fromNow(from, options));
    }
    return { fields };
  },
  timestamp: (text, options) => {
    const usec = parseTimestamp(text, options.nowUsec, options.clock);
    if (usec === null) return refused('timestamp', `Failed to parse "${text}": ${INVALID}`, text, options);
    const fraction = usec % USEC_PER_SEC;
    const seconds = `@${Math.floor(usec / USEC_PER_SEC)}${fraction === 0 ? '' : `.${String(fraction).padStart(6, '0')}`}`;
    return { fields: [['Original form', text], ...momentFields('Normalized form', usec, options), ['UNIX seconds', seconds], fromNow(usec, options)] };
  },
  timespan: (text, options) => {
    const span = parseSec(text);
    if (span.ok === false) return refused('timespan', `Failed to parse time span '${text}': ${strerror(span.errno)}`, text, options);
    return { fields: [['Original', text], ['μs', span.usec === Infinity ? USEC_INFINITY_TEXT : String(span.usec)], ['Human', formatTimespan(span.usec, 0)]] };
  },
};

function isExpressionKind(verb: string): verb is ExpressionKind {
  return verb in ANALYSES;
}

const failure = (stderr: string): { output: string; stderr: string; exitCode: number } => ({ output: '', stderr, exitCode: 1 });

function analyzed(kind: ExpressionKind, expressions: readonly string[], options: AnalyzeOptions): { output: string; stderr: string; exitCode: number } {
  let output = '';
  const errors: string[] = [];
  for (const [index, text] of expressions.entries()) {
    const analysis = ANALYSES[kind](text, options);
    if ('fields' in analysis) output += renderVerticalTable(analysis.fields);
    else errors.push(...analysis.errors);
    if ('errors' in analysis && kind === 'timespan') break;
    if (index < expressions.length - 1) output += '\n';
  }
  return { output: output.replace(/\n$/, ''), stderr: errors.join('\n'), exitCode: errors.length > 0 ? 1 : 0 };
}

function analyseSecurity(ctx: LinuxCommandContext, names: readonly string[]): { output: string; exitCode: number; stderr?: string } {
  const manager = ctx.executor.serviceMgr;
  const palette = ctx.executor.systemdPalette(ctx.outputPiped);
  if (names.length === 0) {
    const running = manager.list().filter((unit) => unitSuffix(unit.name) === 'service' && unit.state !== 'inactive' && unit.type !== 'oneshot');
    return { output: securityOverview(running, palette), exitCode: 0 };
  }
  const errors: string[] = [];
  const found = names.flatMap((name) => {
    const mangled = unitNameMangle(name, { glob: false, warn: true }).name ?? name;
    if (!mangled.endsWith('.service')) { errors.push(`Unit ${name} is not a service unit, refusing.`); return []; }
    const id = mangled.replace(/@\.service$/, '@test-instance.service');
    const unit = manager.status(id);
    if (unit === null) { errors.push(`Unit ${id} not found, cannot analyze.`); return []; }
    if (unit.enabled === 'masked') { errors.push(`Unit ${fullUnitName(unit.name)} is masked, cannot analyze.`); return []; }
    return [unit];
  });
  const details = found.map((unit) => securityDetails(unit, palette)).join('\n\n');
  const overview = names.length > 1 && found.length > 0 ? `\n\n${securityOverview(found, palette)}` : '';
  return { output: details + overview, exitCode: errors.length > 0 ? 1 : 0, ...(errors.length === 0 ? {} : { stderr: errors.join('\n') }) };
}

const VALUED_OPTIONS: ReadonlySet<string> = new Set(['--fuzz', '--iterations', '--base-time', '--from-pattern', '--to-pattern']);

const paintsOutput = (ctx: LinuxCommandContext): boolean => ctx.outputPiped !== true;

function verificationHost({ executor }: LinuxCommandContext): VerificationHost {
  const manager = executor.serviceMgr;
  const { currentUser, currentUid, currentGid } = executor.userMgr;
  return {
    load: (id, directories) => manager.loadForVerification(id, directories),
    triggeredBy: ({ unit }) => (unit === null ? null : manager.triggeredUnit(unit)),
    absolute: (path) => executor.vfs.normalizePath(path, executor.getCwd()),
    executable: (path) => executor.unitExecutable(path, { name: currentUser, uid: currentUid, gid: currentGid }),
    hasManualPage: (page) => executor.hasManualPage(page),
  };
}

interface Listing {
  readonly needsArgument?: boolean;
  readonly takesNone?: boolean;
  readonly show: (ctx: LinuxCommandContext, asked: readonly string[], switches: AnalyzeSwitches) => AnalyzeOutcome;
}

function bootAnalysis({ executor }: LinuxCommandContext): BootAnalysis {
  const manager = executor.serviceMgr;
  return new BootAnalysis(manager.inspector(), manager.list().map(({ name }) => fullUnitName(name)), manager.defaultTarget());
}

const LISTINGS: Readonly<Record<string, Listing>> = {
  time: { takesNone: true, show: (ctx) => bootAnalysis(ctx).time() },
  blame: { takesNone: true, show: (ctx) => bootAnalysis(ctx).blame(ctx.executor.systemdPalette(ctx.outputPiped)) },
  'critical-chain': { show: (ctx, asked, { fuzzUsec }) => bootAnalysis(ctx).criticalChain(asked, fuzzUsec, ctx.executor.systemdPalette(ctx.outputPiped)) },
  plot: {
    takesNone: true,
    show: (ctx) => {
      const { identity, vfs } = ctx.executor;
      return bootAnalysis(ctx).plot({ prettyName: hostnamedOf(ctx.executor).osRelease().prettyName ?? '', hostname: kernelHostname(vfs), kernelName: identity.kernel.sysname, kernelRelease: identity.kernel.release, kernelVersion: identity.kernel.version });
    },
  },
  'unit-files': { show: (ctx, asked) => listUnitFileMap(ctx.executor.vfs, asked) },
  'unit-paths': { takesNone: true, show: () => listUnitPaths() },
  'exit-status': { show: (_ctx, asked) => listExitStatuses(asked) },
  capability: { show: (_ctx, asked) => listCapabilities(asked) },
  'syscall-filter': { show: (ctx, asked) => listSyscallFilters(asked, (path) => ctx.executor.fileAccess().readFile(path), paintsOutput(ctx)) },
  'cat-config': { needsArgument: true, show: (ctx, asked) => catConfig(ctx.executor.fileAccess(), asked, paintsOutput(ctx)) },
  verify: { needsArgument: true, show: (ctx, asked, { checksManual }) => verifyUnits(asked, verificationHost(ctx), checksManual) },
  dot: {
    show: (ctx, asked, { dependencies, from, to }) => {
      const manager = ctx.executor.serviceMgr;
      const units = manager.list().map(({ name }) => fullUnitName(name));
      return dependencyDot({ patterns: asked, from, to, dependencies, onTerminal: paintsOutput(ctx) }, units, manager.inspector());
    },
  },
  condition: { needsArgument: true, show: ({ executor }, asked) => verifyConditions(asked, callerConditionHost(executor), executor.serviceMgr.specifierHost()) },
};

export const systemdAnalyzeCommand: LinuxCommand = {
  name: 'systemd-analyze',
  ownsHelpOption: true,
  needsNetworkContext: true,
  usage: 'systemd-analyze [OPTIONS...] COMMAND ...',
  manSection: 1,
  help: 'Profile systemd, show unit dependencies, check unit files.',
  runWithStatusSync: (ctx, args) => {
    const nowUsec = ctx.executor.serviceMgr.nowUsec();
    const clock = systemdClock(ctx.executor.localZone() ?? 'UTC');
    const words: string[] = [];
    let iterations = 1;
    let dependencies: GraphedDependencies = 'all';
    let checksManual = true;
    let fuzzUsec = 0;
    const from: string[] = [];
    const to: string[] = [];
    let baseUsec = nowUsec;
    for (let index = 0; index < args.length; index++) {
      const [option, inline] = args[index].startsWith('--') && args[index].includes('=') ? [args[index].slice(0, args[index].indexOf('=')), args[index].slice(args[index].indexOf('=') + 1)] : [args[index], undefined];
      if (option === '--') {
        words.push(...args.slice(index + 1));
        break;
      }
      if (option === '--version') return { output: systemdVersionText(ctx.executor.serviceMgr.installedPackageVersion('systemd')), exitCode: 0 };
      if (option === '--help' || option === '-h') return { output: analyzeHelp(paintsOutput(ctx)), exitCode: 0 };
      if (option === '--order' || option === '--require') {
        dependencies = option === '--order' ? 'order' : 'require';
        continue;
      }
      if (option === '--man' || option === '--generators') {
        const wanted = inline === undefined ? true : parseBoolean(inline);
        if (wanted === null) return failure(`Failed to parse boolean argument to ${option}: ${inline}.`);
        if (option === '--man') checksManual = wanted;
        continue;
      }
      if (!VALUED_OPTIONS.has(option)) {
        if (option === '--no-pager' || option === '--system') continue;
        if (option.startsWith('-') && option !== '-') return failure(`systemd-analyze: unrecognized option '${option}'`);
        words.push(args[index]);
        continue;
      }
      const value = inline ?? args[++index];
      if (value === undefined) return failure(`systemd-analyze: option '${option}' requires an argument`);
      if (option === '--fuzz') {
        const span = parseSec(value);
        if (span.ok === false) return failure('');
        fuzzUsec = span.usec;
      } else if (option === '--from-pattern') from.push(value);
      else if (option === '--to-pattern') to.push(value);
      else if (option === '--iterations') {
        const count = safeAtoi(value);
        if (typeof count !== 'number' || count < 0) return failure(`Failed to parse iterations: ${value}`);
        iterations = count;
      } else {
        const parsed = parseTimestamp(value, nowUsec, clock);
        if (parsed === null) return failure(`Failed to parse --base-time= parameter: ${value}`);
        baseUsec = parsed;
      }
    }
    const [verb = 'time', ...expressions] = words;
    if (verb === 'security') return analyseSecurity(ctx, expressions);
    if (verb === 'help') return { output: analyzeHelp(paintsOutput(ctx)), exitCode: 0 };
    const listing = LISTINGS[verb];
    if (listing !== undefined) {
      if (listing.needsArgument === true && expressions.length === 0) return failure('Too few arguments.');
      if (listing.takesNone === true && expressions.length > 0) return failure('Too many arguments.');
      return listing.show(ctx, expressions, { dependencies, from, to, checksManual, fuzzUsec });
    }
    if (!isExpressionKind(verb)) return failure(`Unknown command verb ${verb}.`);
    if (expressions.length === 0) return failure('Too few arguments.');
    return analyzed(verb, expressions, { iterations, baseUsec, nowUsec, clock });
  },
  run: (ctx, args) => systemdAnalyzeCommand.runWithStatusSync!(ctx, args).output,
};
