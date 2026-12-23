import type { UnitInspector } from '../properties/UnitInspector';
import { systemState } from '../properties/ManagerProperties';
import { formatTimestamp, formatTimestampRelative } from '../SystemdTime';
import { controlGroupLines } from './ControlGroupTree';
import { ANSI_HIGHLIGHT_GREEN, ANSI_HIGHLIGHT_RED, ANSI_NORMAL } from './Highlight';

const TREE_PREFIX = '           ';

export function renderSystemStatus(inspector: UnitInspector, color: boolean): string {
  const facts = inspector.managerFacts();
  const state = systemState(facts);
  const [on, off] = color ? [state === 'running' ? ANSI_HIGHLIGHT_GREEN : ANSI_HIGHLIGHT_RED, ANSI_NORMAL] : ['', ''];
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
