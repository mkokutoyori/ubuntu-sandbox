import { strerror } from '@/network/core/Errno';
import { renderTable, type TableCell } from '../../logind/SystemdTable';
import { CAPABILITY_NAMES } from '../../pam/PamLinuxHost';
import { capabilityNumber } from '../CapabilityNumber';
import { exitStatusEntry, exitStatusNamed, namedExitStatuses } from '../ExitStatus';
import { safeAtoi } from '../SafeNumbers';
import { syscallFilterSet, syscallFilterSets, syscallsIn, type SyscallFilterSet } from '../SyscallFilterSets';
import { ANSI_HIGHLIGHT, ANSI_UNDERLINE, painted } from '../systemctl/Highlight';
import { UNIT_LOOKUP_PATHS } from '../UnitLookupPaths';

export interface AnalyzeOutcome {
  readonly output: string;
  readonly exitCode: number;
  readonly stderr?: string;
}

const MAX_EXIT_STATUS = 255;
const TRACED_SYSCALLS = ['/sys/kernel/tracing/available_events', '/sys/kernel/debug/tracing/available_events'];
const SYSCALL_ENTRY = 'syscalls:sys_enter_';
const text = (value: string | null): TableCell => ({ kind: 'string', value });
const number = (value: number): TableCell => ({ kind: 'uid', value });
const refusal = (stderr: string, output = ''): AnalyzeOutcome => ({ output, stderr, exitCode: 1 });
const shown = (table: string): AnalyzeOutcome => ({ output: table.replace(/\n$/, ''), exitCode: 0 });

export function listUnitPaths(): AnalyzeOutcome {
  return { output: UNIT_LOOKUP_PATHS.join('\n'), exitCode: 0 };
}

export function listExitStatuses(asked: readonly string[]): AnalyzeOutcome {
  const entries = asked.length === 0 ? namedExitStatuses() : [];
  for (const status of asked) {
    const parsed = exitStatusNamed(status) ?? safeAtoi(status);
    if (typeof parsed !== 'number' || parsed < 0 || parsed > MAX_EXIT_STATUS) return refusal(`Invalid exit status "${status}".`);
    entries.push(exitStatusEntry(parsed));
  }
  return shown(renderTable(
    [{ header: 'name', align: 'left' }, { header: 'status', align: 'right' }, { header: 'class', align: 'left' }],
    entries.map(({ name, code, group }) => [text(name), number(code), text(group)]), true));
}

export function listCapabilities(asked: readonly string[]): AnalyzeOutcome {
  const numbers: number[] = asked.length === 0 ? [...CAPABILITY_NAMES.keys()] : [];
  for (const name of asked) {
    const found = capabilityNumber(name);
    if (found === null || found >= CAPABILITY_NAMES.length) return refusal(`Capability "${name}" not known.`);
    numbers.push(found);
  }
  return shown(renderTable(
    [{ header: 'name', align: 'left' }, { header: 'number', align: 'right' }],
    numbers.sort((a, b) => a - b).map((value) => [text(CAPABILITY_NAMES[value]), number(value)]), true));
}

function describedSet({ name, description, members }: SyscallFilterSet, color: boolean): string {
  return [painted(name, ANSI_HIGHLIGHT, color), `    # ${description}`, ...members.map((member) => `    ${member.startsWith('@') ? painted(member, ANSI_UNDERLINE, color) : member}`)].join('\n');
}

function remainder(title: string, explanation: string, calls: ReadonlySet<string>, color: boolean): string[] {
  return calls.size === 0 ? [] : [[`# ${painted(title, ANSI_HIGHLIGHT, color)} (${explanation}):`, ...[...calls].sort().map((call) => `#   ${call}`)].join('\n')];
}

export function listSyscallFilters(asked: readonly string[], readFile: (path: string) => string | null, color: boolean): AnalyzeOutcome {
  if (asked.length > 0) {
    const sets: string[] = [];
    for (const name of asked) {
      const set = syscallFilterSet(name);
      if (set === null) return refusal(`Filter set "${name}" not found.`, sets.join('\n\n'));
      sets.push(describedSet(set, color));
    }
    return { output: sets.join('\n\n'), exitCode: 0 };
  }
  const sets = syscallFilterSets();
  const grouped = new Set(sets.filter(({ name }) => name !== '@known').flatMap(({ name }) => syscallsIn(name)));
  const ungrouped = new Set(syscallsIn('@known').filter((call) => !grouped.has(call)));
  const traced = TRACED_SYSCALLS.map(readFile).find((events) => events !== null) ?? null;
  const everywhere = new Set([...grouped, ...syscallsIn('@known')]);
  const unlisted = new Set((traced ?? '').split('\n').filter((event) => event.startsWith(SYSCALL_ENTRY)).map((event) => event.slice(SYSCALL_ENTRY.length)).filter((call) => !everywhere.has(call)));
  const output = [
    ...sets.map((set) => describedSet(set, color)),
    ...remainder('Ungrouped System Calls', 'known but not included in any of the groups except @known', ungrouped, color),
    ...remainder('Unlisted System Calls', 'supported by the local kernel, but not included in any of the groups listed above', unlisted, color),
  ].join('\n\n');
  if (traced !== null) return { output, exitCode: 0 };
  return { output: `${output}\n`, exitCode: 0, stderr: `# Not showing unlisted system calls, couldn't retrieve kernel system call list: ${strerror('ENOENT')}` };
}
