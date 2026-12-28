import type { LinkStateEngine } from '../../../ospf/LinkStateEngine';
import type { GracefulRestartRequest } from '../../../ospf/GracefulRestart';
import type { GracefulRestartReason } from '../../../ospf/types';
import type { OspfRestartSettings } from './DynamicRoutingTypes';

export const SOFTWARE_RESTART: GracefulRestartReason = 1;
export const CONTROL_PROCESSOR_SWITCH: GracefulRestartReason = 3;

export function restartsGracefully(settings: OspfRestartSettings | undefined): settings is OspfRestartSettings {
  return settings?.mode === 'graceful-restart';
}

export function gracefulRestartOf(settings: OspfRestartSettings | undefined, reason: GracefulRestartReason): GracefulRestartRequest | null {
  if (!restartsGracefully(settings)) return null;
  return {
    periodSec: settings.periodSec, reason, tolerance: settings.onTopologyChange ? 'changes-ignored' : 'any-change-ends',
  };
}

export function applyRestartSettings(engine: LinkStateEngine, settings: OspfRestartSettings | undefined): void {
  engine.setGracefulHelper({ enabled: restartsGracefully(settings), strictLsaChecking: false });
}
