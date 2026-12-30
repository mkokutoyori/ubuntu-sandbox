import { DEFAULT_GRACE_PERIOD_SEC } from '../../../ospf/GracefulRestart';
import type { OspfRestartConfiguration } from '../../router/RouterOSPFIntegration';
import { VRP_WRONG_PARAMETER } from './HuaweiConfigCommands';

const LONGEST_PERIOD_SEC = 1800;

const HELPER_LIMITS: Readonly<Record<string, OspfRestartConfiguration['helper']>> = {
  'ignore-external-lsa': { ignoresExternalChanges: true },
  'planned-only': { plannedOnly: true },
  never: { enabled: false },
};

export function vrpRestart(args: readonly string[], current: OspfRestartConfiguration | undefined): OspfRestartConfiguration | string {
  const words = args.map((arg) => arg.toLowerCase());
  if (words.length === 0) return { periodSec: DEFAULT_GRACE_PERIOD_SEC, helper: { enabled: true, ...current?.helper } };
  if (words[0] === 'period' && words.length === 2) {
    const periodSec = Number(words[1]);
    return Number.isInteger(periodSec) && periodSec >= 1 && periodSec <= LONGEST_PERIOD_SEC
      ? { periodSec, helper: { enabled: true, ...current?.helper } } : VRP_WRONG_PARAMETER;
  }
  const limits = words.slice(1);
  const known = limits.every((word) => word in HELPER_LIMITS) && (!limits.includes('never') || limits.length === 1);
  if (words[0] !== 'helper-role' || limits.length === 0 || !known) return VRP_WRONG_PARAMETER;
  return { ...current, helper: Object.assign({ enabled: true }, ...limits.map((word) => HELPER_LIMITS[word])) };
}

export function vrpRestartLines(restart: OspfRestartConfiguration | undefined): string[] {
  if (!restart) return [];
  const { periodSec, helper } = restart;
  const limits = [
    ...(helper?.enabled === false ? ['never'] : []),
    ...(helper?.ignoresExternalChanges ? ['ignore-external-lsa'] : []), ...(helper?.plannedOnly ? ['planned-only'] : []),
  ];
  return [
    ...(periodSec === undefined ? [] : [` graceful-restart${periodSec === DEFAULT_GRACE_PERIOD_SEC ? '' : ` period ${periodSec}`}`]),
    ...(limits.length > 0 ? [` graceful-restart helper-role ${limits.join(' ')}`] : []),
  ];
}
