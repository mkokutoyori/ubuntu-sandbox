import type { LinuxService } from '../service/LinuxService';
import { fullUnitName } from './DependencyGraph';
import { SECURITY_ASSESSORS, type SecurityAssessor, type SecurityCheck } from './SecurityAssessors';
import { syscallsIn } from './SyscallFilterSets';
import { sandboxOf, type NameFilter, type UnitSandbox } from './UnitSandbox';
import { systemdPalette, type SystemdPalette } from './SystemdColors';
import { renderTable, type TableCell } from './SystemdTable';

const NOT_APPLICABLE = null;

interface Verdict {
  readonly badness: number | null;
  readonly description?: string;
}

interface Exposure {
  readonly level: number;
  readonly predicate: string;
  readonly smiley: string;
}

const EXPOSURES: ReadonlyArray<readonly [number, string, string]> = [
  [100, 'DANGEROUS', '🤢'], [90, 'UNSAFE', '😨'], [75, 'EXPOSED', '🙁'], [50, 'MEDIUM', '😐'], [10, 'OK', '🙂'], [1, 'SAFE', '😀'], [0, 'PERFECT', '😇'],
];

const ceilingDivision = (value: number, divisor: number): number => Math.ceil(value / divisor);
const tenths = (value: number): string => `${Math.floor(value / 10)}.${value % 10}`;

function runsPrivileged(u: LinuxService, sandbox: UnitSandbox): boolean {
  const user = sandbox.last('User') ?? '';
  return user === '0' || user === 'root' || (!u.dynamicUser && user === '');
}

function userVerdict(u: LinuxService, sandbox: UnitSandbox): Verdict {
  const user = sandbox.last('User') ?? '';
  if (user === 'nobody') return { badness: 9, description: "Service runs under as 'nobody' user, which should not be used for services" };
  if (u.dynamicUser && user !== '0' && user !== 'root') return { badness: 0, description: 'Service runs under a transient non-root user identity' };
  if (!['', '0', 'root'].includes(user)) return { badness: 0, description: 'Service runs under a static non-root user identity' };
  return { badness: 10 };
}

const HOME_VERDICTS: Readonly<Record<UnitSandbox['protectHome'], Verdict>> = {
  no: { badness: 10, description: 'Service has full access to home directories' },
  'read-only': { badness: 5, description: 'Service has read-only access to home directories' },
  tmpfs: { badness: 1, description: 'Service has access to fake empty home directories' },
  yes: { badness: 0, description: 'Service has no access to home directories' },
};

const SYSTEM_VERDICTS: Readonly<Record<UnitSandbox['protectSystem'], Verdict>> = {
  no: { badness: 10, description: 'Service has full access to the OS file hierarchy' },
  yes: { badness: 5, description: 'Service has limited write access to the OS file hierarchy' },
  full: { badness: 3, description: 'Service has very limited write access to the OS file hierarchy' },
  strict: { badness: 0, description: 'Service has strict read-only access to the OS file hierarchy' },
};

function umaskVerdict(umask: number): Verdict {
  const created = "Files created by service are";
  if ((umask & 0o002) === 0) return { badness: 10, description: `${created} world-writable by default` };
  if ((umask & 0o004) === 0) return { badness: 5, description: `${created} world-readable by default` };
  if ((umask & 0o020) === 0) return { badness: 2, description: `${created} group-writable by default` };
  if ((umask & 0o040) === 0) return { badness: 1, description: `${created} group-readable by default` };
  return { badness: 0, description: `${created} accessible only by service's own user by default` };
}

function architecturesVerdict(names: readonly string[]): Verdict {
  if (names.length === 0) return { badness: 10, description: 'Service may execute system calls with all ABIs' };
  if (names.length === 1 && names[0] === 'native') return { badness: 0, description: 'Service may execute system calls only with native ABI' };
  return { badness: 8, description: 'Service may execute system calls with multiple ABIs' };
}

function syscallsVerdict(filter: NameFilter | null, set: string): Verdict {
  if (filter === null || (!filter.allowList && filter.names.size === 0)) return { badness: 10, description: 'Service does not filter system calls' };
  const offender = syscallsIn(set).find((name) => filter.names.has(name) === filter.allowList);
  const kind = filter.allowList ? 'allow' : 'deny';
  const included = filter.allowList === (offender !== undefined);
  const example = offender === undefined ? '' : ` (e.g. ${offender} is allowed)`;
  return {
    badness: offender === undefined ? 0 : filter.allowList ? 9 : 10,
    description: `System call ${kind} list defined for service, and ${set} is ${included ? '' : 'not '}included${example}`,
  };
}

function addressVerdict(sandbox: UnitSandbox): Verdict {
  const denied = new Set(sandbox.words('IPAddressDeny'));
  if (!denied.has('any') && !(denied.has('0.0.0.0/0') && denied.has('::/0'))) return { badness: 10, description: 'Service does not define an IP address allow list' };
  const allowed = sandbox.words('IPAddressAllow');
  const local = (entry: string): boolean => ['localhost', '127.0.0.0/8', '::1/128', '::1'].includes(entry);
  if (allowed.some((entry) => !local(entry))) return { badness: 5, description: 'Service defines IP address allow list with non-localhost entries' };
  if (allowed.length > 0) return { badness: 2, description: 'Service defines IP address allow list with only localhost entries' };
  return { badness: 0, description: 'Service blocks all IP address ranges' };
}

function deviceVerdict(sandbox: UnitSandbox): Verdict {
  if (sandbox.devicePolicy === 'auto') return { badness: 10, description: 'Service has no device ACL' };
  return sandbox.deviceAllow.length > 0
    ? { badness: 5, description: 'Service has a device ACL with some special devices' }
    : { badness: 0, description: 'Service has a minimal device ACL' };
}

const KNOWN_FAMILIES: Readonly<Record<string, string>> = { AF_INET: 'inet', AF_INET6: 'inet', AF_UNIX: 'unix', AF_NETLINK: 'netlink', AF_PACKET: 'packet' };

function familyRestricted(filter: NameFilter | null, family: string): boolean {
  const named = [...(filter?.names ?? [])].some((name) => (KNOWN_FAMILIES[name] ?? 'other') === family);
  return named !== (filter?.allowList ?? false);
}

function verdictOf(check: SecurityCheck, u: LinuxService, sandbox: UnitSandbox): Verdict {
  const unless = (good: boolean): Verdict => ({ badness: good ? 0 : 1 });
  switch (check.kind) {
    case 'enabled': return unless(sandbox.enabled(check.setting) !== (check.inverted === true));
    case 'capabilities': return unless(!check.names.some((name) => sandbox.capabilities.has(name)));
    case 'namespace': return unless(!sandbox.allowedNamespaces.has(check.name));
    case 'address-family': return unless(sandbox.addressFamilies !== null && familyRestricted(sandbox.addressFamilies, check.family));
    case 'syscalls': return syscallsVerdict(sandbox.syscalls, check.set);
    case 'user': return userVerdict(u, sandbox);
    case 'supplementary-groups': return runsPrivileged(u, sandbox) ? { badness: NOT_APPLICABLE } : unless(sandbox.words('SupplementaryGroups').length === 0);
    case 'remove-ipc': return runsPrivileged(u, sandbox) ? { badness: NOT_APPLICABLE } : unless(sandbox.enabled('RemoveIPC'));
    case 'protect-home': return HOME_VERDICTS[sandbox.protectHome];
    case 'protect-system': return SYSTEM_VERDICTS[sandbox.protectSystem];
    case 'root-directory': return unless(['RootDirectory', 'RootImage'].some((setting) => !['', '/'].includes(sandbox.last(setting) ?? '')));
    case 'umask': return umaskVerdict(sandbox.umask);
    case 'keyring-mode': return unless((sandbox.last('KeyringMode') ?? 'private') === 'private');
    case 'protect-proc': {
      const mode = sandbox.last('ProtectProc');
      return { badness: mode === 'noaccess' ? 1 : mode === 'invisible' || mode === 'ptraceable' ? 0 : 3 };
    }
    case 'proc-subset': return unless(sandbox.last('ProcSubset') === 'pid');
    case 'notify-access': return unless(sandbox.last('NotifyAccess') !== 'all');
    case 'system-call-architectures': return architecturesVerdict(sandbox.words('SystemCallArchitectures'));
    case 'ip-address-allow': return addressVerdict(sandbox);
    case 'device-allow': return deviceVerdict(sandbox);
    case 'ambient-capabilities': return unless(sandbox.ambientCapabilities.size === 0);
  }
}

interface AssessedRow {
  readonly assessor: SecurityAssessor;
  readonly verdict: Verdict;
}

function assess(u: LinuxService): { rows: readonly AssessedRow[]; weight: number; exposure: Exposure } {
  const sandbox = sandboxOf(u);
  const early = u.defaultDependencies === false;
  const rows = SECURITY_ASSESSORS.map((assessor): AssessedRow => ({
    assessor,
    verdict: assessor.needsDefaultDependencies && early
      ? { badness: NOT_APPLICABLE, description: 'Service runs in special boot phase, option is not appropriate' }
      : verdictOf(assessor.check, u, sandbox),
  }));
  const rated = rows.filter((row) => row.verdict.badness !== null);
  const weight = rated.reduce((sum, row) => sum + row.assessor.weight, 0);
  const badness = rated.reduce((sum, row) => sum + ceilingDivision(row.verdict.badness! * row.assessor.weight, row.assessor.range), 0);
  const level = ceilingDivision(badness * 100, weight);
  const [, predicate, smiley] = EXPOSURES.find(([from]) => level >= from)!;
  return { rows, weight, exposure: { level, predicate, smiley } };
}

const text = (value: string, color = ''): TableCell => ({ kind: 'string', value, color });

function exposureColor(level: number, palette: SystemdPalette): string {
  if (level >= 90) return palette.highlightRed;
  if (level >= 75) return palette.highlightYellow;
  return level >= 50 ? '' : palette.highlightGreen;
}

function detailRow({ assessor, verdict }: AssessedRow, weight: number, palette: SystemdPalette): TableCell[] {
  const { badness } = verdict;
  const mark = badness === null ? ' ' : badness === 0 ? '✓' : '✗';
  const fallback = badness === null ? assessor.notApplicable : badness === assessor.range ? assessor.bad : badness === 0 ? assessor.good : undefined;
  const exposure = badness === null || badness === 0 ? '' : tenths(ceilingDivision(ceilingDivision(badness * assessor.weight * 100, assessor.range), weight));
  const markColor = badness === null ? '' : badness === 0 ? palette.highlightGreen : palette.highlightRed;
  return [text(mark, markColor), text(assessor.id), text(verdict.description ?? fallback ?? ''), text(exposure)];
}

export function securityDetails(u: LinuxService, palette: SystemdPalette = systemdPalette(false)): string {
  const { rows, weight, exposure } = assess(u);
  const sorted = [...rows].sort((a, b) => b.assessor.weight - a.assessor.weight || (a.assessor.id < b.assessor.id ? -1 : 1));
  const table = renderTable([
    { header: ' ', align: 'left' }, { header: 'name', align: 'left' }, { header: 'description', align: 'left' }, { header: 'exposure', align: 'right' },
  ], sorted.map((row) => detailRow(row, weight, palette)), true, palette);
  return `${table}\n→ ${palette.highlight}Overall exposure level for ${fullUnitName(u.name)}${palette.normal}: ${exposureColor(exposure.level, palette)}${tenths(exposure.level)} ${exposure.predicate}${palette.normal} ${exposure.smiley}`;
}

export function securityOverview(units: readonly LinuxService[], palette: SystemdPalette = systemdPalette(false)): string {
  const rows = units.map((u): TableCell[] => {
    const { exposure } = assess(u);
    return [text(fullUnitName(u.name)), text(tenths(exposure.level)), text(exposure.predicate, exposureColor(exposure.level, palette)), text(exposure.smiley)];
  });
  return renderTable([
    { header: 'unit', align: 'left' }, { header: 'exposure', align: 'right' }, { header: 'predicate', align: 'left' }, { header: 'happy', align: 'left' },
  ], rows, true, palette).replace(/\n$/, '');
}

