import { choice, count, enable, type FortiAttributeSpec, type FortiObjectView } from './types';
import type { OspfRestartSettings } from '../../../routing/DynamicRoutingTypes';

const LONGEST_PERIOD_SEC = 3600;
const DEFAULT_PERIOD_SEC = 120;

export const ospfRestartTuning = (): FortiAttributeSpec[] => [
  count('restart-period', 'Graceful restart period in seconds.', 1, LONGEST_PERIOD_SEC, DEFAULT_PERIOD_SEC),
  enable('restart-on-topology-change', 'Enable/disable continuing graceful restart upon topology change.'),
];

export const OSPF_RESTART_MODE: FortiAttributeSpec = choice('restart-mode', 'OSPF restart mode (graceful or LLS).', [
  { keyword: 'none', description: 'Hitless restart disabled.' },
  { keyword: 'lls', description: 'LLS mode.' },
  { keyword: 'graceful-restart', description: 'Graceful Restart Mode.' },
], 'none');

export function ospfRestartOf(object: FortiObjectView): OspfRestartSettings {
  return {
    mode: object.effective('restart-mode')[0] ?? 'none',
    periodSec: Number(object.effective('restart-period')[0] ?? DEFAULT_PERIOD_SEC),
    onTopologyChange: object.effective('restart-on-topology-change')[0] === 'enable',
  };
}
