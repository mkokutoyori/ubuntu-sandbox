import type { UnitInspector } from '../properties/UnitInspector';
import { systemState } from '../properties/ManagerProperties';
import { formatTimestamp, formatTimestampRelative } from '../SystemdTime';
import { controlGroupLines } from './ControlGroupTree';
import { systemdPalette } from '../SystemdColors';

const TREE_PREFIX = '           ';

export function renderSystemStatus(inspector: UnitInspector, color: boolean): string {
  const facts = inspector.managerFacts();
  const state = systemState(facts);
  const { normal: off, ...shades } = systemdPalette(color);
  const on = state === 'running' ? shades.highlightGreen : state === 'degraded' ? shades.highlightRed : shades.highlightYellow;
  return [
    `${on}●${off} ${inspector.machine.hostname()}`,
    `    State: ${on}${state}${off}`,
    '     Jobs: 0 queued',
    `   Failed: ${facts.failedUnits} units`,
    `    Since: ${formatTimestamp(facts.bootUsec, 'pretty', inspector.clock) ?? 'n/a'}; ${formatTimestampRelative(inspector.nowUsec, facts.bootUsec, false) ?? 'now'}`,
    '   CGroup: /',
    ...controlGroupLines(inspector.processes, '/', TREE_PREFIX),
  ].join('\n');
}
