import type { SysCtlResult } from '../../LinuxProcessCommands';
import type { LinuxService } from '../../service/LinuxService';
import { fullUnitName, unitSuffix } from '../DependencyGraph';
import { PERSISTENT_CONTROL_DIR, RUNTIME_CONTROL_DIR } from '../UnitLookupPaths';
import type { UnitInspector } from '../properties/UnitInspector';
import { assignProperty, type PropertyDropIn } from './UnitPropertyAssignment';

export interface ConfiguredUnits {
  status(name: string): LinuxService | null;
  writeControlDropIn(unit: LinuxService, path: string, content: string): void;
}

const HEADER = '# This is a drop-in unit file extension, created via "systemctl set-property"\n# or an equivalent operation. Do not edit.\n';
const SECTION_TITLES = { service: 'Service', socket: 'Socket', timer: 'Timer', path: 'Path', scope: 'Scope' } as const;

const failed = (output: string): SysCtlResult => ({ output, exitCode: 1 });

export function runSystemctlSetProperty(args: readonly string[], units: ConfiguredUnits, inspector: UnitInspector, resolve: (operand: string) => string): SysCtlResult {
  const operands = args.filter((arg) => !arg.startsWith('-'));
  if (operands.length < 2) return failed('Too few arguments.');
  const [operand, ...assignments] = operands;
  const name = resolve(operand);
  const id = fullUnitName(name);
  const type = unitSuffix(id);
  if (type === 'target') return failed('Not supported unit type');
  const assigned = assignments.map((assignment) => assignProperty(type, assignment));
  const refused = assigned.find((each) => 'refusal' in each);
  if (refused !== undefined && 'refusal' in refused) return failed(refused.refusal);
  const unit = units.status(name);
  const serverError = (reason: string): SysCtlResult => failed(`Failed to set unit properties on ${id}: ${reason}`);
  if (unit === null) return serverError(`Unit ${id} not found.`);
  if (unit.enabled === 'masked') return serverError(`Unit ${id} is masked.`);
  const applies = assigned.flatMap((each) => ('apply' in each ? [each.apply] : []));
  const settings = inspector.settingsOf(unit);
  for (const apply of applies) {
    const checked = apply(settings);
    if ('fault' in checked) return serverError(checked.fault);
  }
  const directory = `${args.includes('--runtime') ? RUNTIME_CONTROL_DIR : PERSISTENT_CONTROL_DIR}/${id}.d`;
  for (const apply of applies) {
    const dropIn = apply(inspector.settingsOf(units.status(name) ?? unit));
    if ('fault' in dropIn) continue;
    units.writeControlDropIn(unit, `${directory}/50-${dropIn.name}.conf`, dropInText(dropIn, SECTION_TITLES[type]));
  }
  return { output: '', exitCode: 0 };
}

function dropInText({ section, lines }: PropertyDropIn, unitSection: string): string {
  return `${HEADER}[${section === '' ? unitSection : section}]\n${lines.join('\n')}\n`;
}
