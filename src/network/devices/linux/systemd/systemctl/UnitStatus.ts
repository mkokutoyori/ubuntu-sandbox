import type { ServiceUnit } from '../../LinuxServiceManager';
import type { LinuxService } from '../../service/LinuxService';
import { formatBytes } from '../../journal/JournalText';
import { shownExitStatus } from '../ExitStatus';
import { endsDaemonCleanly } from '../RestartPolicy';
import { isPathFailure } from '../PathUnits';
import { isServiceResult } from '../ServiceRun';
import { formatTimespan, formatTimestamp, formatTimestampRelative, USEC_PER_MSEC } from '../SystemdTime';
import { vendorPresetOf } from '../UnitFileList';
import { statusTimestampUsec } from '../UnitTimestamps';
import type { UnitCondition } from '../conditions/UnitCondition';
import type { ResourceControl } from '../properties/ResourceControl';
import type { UnitInspector } from '../properties/UnitInspector';
import { listenedAddresses, memoryAvailable, type UnitFacts } from '../properties/UnitProperties';
import { isTransientUnit } from '../UnitLookupPaths';
import { controlGroupLines } from './ControlGroupTree';
import { painted, systemdPalette } from '../SystemdColors';

const TREE_PREFIX = '             ';

interface Paint {
  readonly on: string;
  readonly off: string;
}

const UNPAINTED: Paint = { on: '', off: '' };
export const alarming = (color: boolean): Paint => {
  const { highlightRed, normal } = systemdPalette(color);
  return { on: highlightRed, off: normal };
};

function statePaint(state: string | undefined, color: boolean): Paint {
  const { highlightGreen, normal } = systemdPalette(color);
  if (state === 'failed') return alarming(color);
  return state === 'active' ? { on: highlightGreen, off: normal } : UNPAINTED;
}

function stateGlyph(state: string | undefined): string {
  if (state === 'failed') return '×';
  return state === 'inactive' || state === undefined ? '○' : '●';
}

export function unitFailedResult(u: ServiceUnit): string {
  if (u.failedReason !== undefined && (isServiceResult(u.failedReason) || isPathFailure(u.failedReason))) return u.failedReason;
  return u.lastExit?.signal === undefined ? 'exit-code' : 'signal';
}

function endedCleanly(u: LinuxService): boolean {
  const exit = u.lastExit;
  if (exit === undefined) return true;
  return exit.signal === undefined ? (exit.code ?? 0) === 0 : endsDaemonCleanly(exit.signal);
}

function activeHead(u: LinuxService): { head: string; result: string } {
  switch (u.state) {
    case 'active':
      return { head: `active (${u.subState()})`, result: '' };
    case 'activating':
      return u.autoRestartPending
        ? { head: 'activating (auto-restart)', result: endedCleanly(u) ? '' : ` (Result: ${unitFailedResult(u)})` }
        : { head: `activating (${u.runState ?? 'start'})`, result: '' };
    case 'deactivating':
      return { head: `deactivating (${u.runState ?? 'stop'})`, result: '' };
    case 'failed':
      return { head: 'failed', result: ` (Result: ${unitFailedResult(u)})` };
    default:
      return { head: 'inactive (dead)', result: '' };
  }
}

function moment(usec: number, inspector: UnitInspector): { absolute: string; relative: string } | null {
  const absolute = formatTimestamp(usec, 'pretty', inspector.clock);
  return absolute === null ? null : { absolute, relative: formatTimestampRelative(inspector.nowUsec, usec, false) ?? '' };
}

function activeLine(u: LinuxService, inspector: UnitInspector, { on, off }: Paint): string {
  const { head, result } = activeHead(u);
  const timestamp = statusTimestampUsec(u.timestamps ?? {}, u.state);
  const since = timestamp === undefined ? null : moment(timestamp, inspector);
  return `     Active: ${on}${head}${off}${result}${since === null ? '' : ` since ${since.absolute}${since.relative === '' ? '' : `; ${since.relative}`}`}`;
}

function loadedLine(u: LinuxService, { id, loadState }: UnitFacts, color: boolean): string {
  const { on, off } = alarming(color);
  if (loadState === 'bad-setting') return `     Loaded: ${on}bad-setting${off} (Reason: Unit ${id} has a bad unit file setting.)`;
  if (loadState === 'masked') return `     Loaded: masked (Reason: Unit ${id} is masked.)`;
  if (u.loadedFrom === '') return '     Loaded: loaded';
  const vendorPreset = vendorPresetOf(u.enabled);
  return `     Loaded: loaded (${u.sourcePath ?? u.loadedFrom}; ${u.enabled}${vendorPreset === null ? '' : `; vendor preset: ${vendorPreset}`})`;
}

function dropInLines(paths: readonly string[]): string[] {
  const directories: Array<{ directory: string; files: string[] }> = [];
  for (const path of paths) {
    const cut = path.lastIndexOf('/');
    const directory = path.slice(0, cut);
    const current = directories.at(-1);
    if (current?.directory === directory) current.files.push(path.slice(cut + 1));
    else directories.push({ directory, files: [path.slice(cut + 1)] });
  }
  return directories.flatMap(({ directory, files }, index) => [`${index === 0 ? '    Drop-In: ' : TREE_PREFIX}${directory}`, `${TREE_PREFIX}└─${files.join(', ')}`]);
}

function checkLine(heading: string, usec: number, inspector: UnitInspector, verdict: string): string {
  const at = moment(usec, inspector);
  return `${heading} start ${verdict} at ${at?.absolute ?? ''}${at === null || at.relative === '' ? '' : `; ${at.relative}`}`;
}

function conditionLines(u: LinuxService, inspector: UnitInspector, color: boolean): string[] {
  if (u.conditionCheck === undefined || u.conditionCheck.holds) return [];
  const unmet = [...u.conditions.conditions].reverse().filter((condition) => condition.unmet);
  return [
    checkLine('  Condition:', u.conditionCheck.usec, inspector, painted('condition failed', 'highlightYellow', color)),
    ...unmet.map((condition, index) => `${TREE_PREFIX}${index === unmet.length - 1 ? '└─' : '├─'} ${condition.name}=${condition.value} was not met`),
  ];
}

function assertLines(u: LinuxService, inspector: UnitInspector, color: boolean): string[] {
  if (u.assertCheck === undefined || u.assertCheck.holds) return [];
  const { on, off } = alarming(color);
  const failed = u.conditions.asserts.reduce<UnitCondition | null>((shown, assert) => (assert.unmet && (!assert.trigger || shown === null) ? assert : shown), null);
  const reason = failed === null ? [] : [failed.trigger ? 'none of the trigger assertions were met' : `${failed.name}=${failed.value} was not met`];
  return [checkLine('     Assert:', u.assertCheck.usec, inspector, `${on}assertion failed${off}`), ...reason.map((text) => `${TREE_PREFIX}${text}`)];
}

function relatedLines(heading: string, units: readonly string[], inspector: UnitInspector, color: boolean, glyphOf: (state: string | undefined) => string): string[] {
  return units.map((unit, index) => {
    const state = inspector.stateOf(unit);
    const { on, off } = statePaint(state, color);
    return `${index === 0 ? heading : ' '.repeat(12)} ${on}${glyphOf(state)}${off} ${unit}`;
  });
}

function triggerLine({ timer, type }: UnitFacts, inspector: UnitInspector): string[] {
  if (type !== 'timer') return [];
  const next = timer === null ? null : moment(timer.nextUsec, inspector);
  return [`    Trigger: ${next === null || next.relative === '' ? 'n/a' : `${next.absolute}; ${next.relative}`}`];
}

const headed = (heading: string, texts: readonly string[]): string[] => texts.map((text, index) => `   ${(index === 0 ? heading : '').padStart(9)} ${text}`);

function exitCause(exit: NonNullable<ServiceUnit['lastExit']>): string {
  if (exit.signal !== undefined) return `code=killed, signal=${exit.signal.replace(/^SIG/, '')}`;
  return `code=exited, status=${shownExitStatus(exit.code ?? 0)}`;
}

function processLines(u: LinuxService, inspector: UnitInspector, color: boolean): string[] {
  const lines = (u.finishedCommands ?? []).map((finished) => {
    const clean = finished.signal === undefined ? finished.code === 0 : endsDaemonCleanly(finished.signal);
    const { on, off } = clean ? UNPAINTED : alarming(color);
    return `    Process: ${finished.pid} ${finished.key}=${finished.argv} ${on}(${exitCause(finished)})${off}`;
  });
  if (u.finishedCommands === undefined && u.lastExit !== undefined && u.mainPid === undefined) {
    lines.push(`    Process: ${u.lastExit.pid === undefined ? '' : `${u.lastExit.pid} `}ExecStart=${u.execStart} (${exitCause(u.lastExit)})`);
  }
  const main = u.mainPid !== undefined ? `   Main PID: ${u.mainPid} (${inspector.commOf(u.mainPid)})`
    : u.lastExit?.pid !== undefined ? `   Main PID: ${u.lastExit.pid} (${exitCause(u.lastExit)})` : '';
  const control = u.controlPid === undefined ? '' : `${main === '' ? 'Cntrl PID: ' : '; Control PID: '}${u.controlPid} (${inspector.commOf(u.controlPid)})`;
  if (main + control !== '') lines.push(main + control);
  if (u.statusText !== undefined && u.statusText !== '') lines.push(`     Status: "${u.statusText}"`);
  return lines;
}

function memoryBounds(resources: ResourceControl, available: number): string {
  const protection = (name: string, bytes: number): string[] => (bytes > 0 ? [`${name}: ${bytes === Infinity ? 'infinity' : formatBytes(bytes)}`] : []);
  const limit = (name: string, bytes: number): string[] => (bytes === Infinity ? [] : [`${name}: ${formatBytes(bytes)}`]);
  const bounds = [
    ...protection('min', resources.memoryMin), ...protection('low', resources.memoryLow), ...limit('high', resources.memoryHigh), ...limit('max', resources.memoryMax),
    ...limit('swap max', resources.memorySwapMax), ...limit('limit', resources.memoryLimit), ...limit('available', available),
  ];
  return bounds.length === 0 ? '' : ` (${bounds.join(' ')})`;
}

function usageLines(facts: UnitFacts, inspector: UnitInspector): string[] {
  const { usage, resources, controlGroup } = facts;
  if (usage === null) return [];
  return [
    `      Tasks: ${usage.tasks}${resources.tasksMax === Infinity ? '' : ` (limit: ${resources.tasksMax})`}`,
    `     Memory: ${formatBytes(usage.memoryBytes)}${memoryBounds(resources, memoryAvailable(facts))}`,
    `        CPU: ${formatTimespan(usage.cpuUsec, USEC_PER_MSEC)}`,
    `     CGroup: ${controlGroup}`,
    ...controlGroupLines(inspector.processes, controlGroup, TREE_PREFIX),
  ];
}

export function renderUnitStatus(u: LinuxService, inspector: UnitInspector, color: boolean): string {
  const facts = inspector.facts(u.name, 'pretty');
  const paint = statePaint(u.state, color);
  return [
    `${paint.on}${stateGlyph(u.state)}${paint.off} ${facts.id}${facts.loadState === 'masked' || u.description === facts.id ? '' : ` - ${u.description}`}`,
    loadedLine(u, facts, color),
    ...(isTransientUnit(u) ? ['  Transient: yes'] : []),
    ...dropInLines(facts.dropInPaths),
    activeLine(u, inspector, paint),
    ...relatedLines('TriggeredBy:', facts.relations('TriggeredBy'), inspector, color, stateGlyph),
    ...triggerLine(facts, inspector),
    ...relatedLines('   Triggers:', facts.relations('Triggers'), inspector, color, () => '●'),
    ...conditionLines(u, inspector, color),
    ...assertLines(u, inspector, color),
    ...headed('Docs:', u.documentation),
    ...headed('Listen:', listenedAddresses(facts.settings).map(([kind, address]) => `${address} (${kind})`)),
    ...processLines(u, inspector, color),
    ...usageLines(facts, inspector),
  ].join('\n');
}

export function unitFileChangedWarning(id: string, color: boolean): string {
  const { on, off } = alarming(color);
  return `${on}Warning:${off} The unit file, source configuration file or drop-ins of ${id} changed on disk. Run 'systemctl daemon-reload' to reload units.`;
}
