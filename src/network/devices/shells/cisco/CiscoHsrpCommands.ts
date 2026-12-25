/**
 * CiscoHsrpCommands — HSRP (`standby …`) interface config + the
 * `show standby` family, projecting the REAL FhrpRepository state.
 *
 * Router-only (the project's switches are L2): kept out of the shared
 * base to avoid shadowing and respect the L2/L3 split.
 */
import type { Router } from '../../Router';
import { FhrpRepository, hsrpVirtualMac, type HsrpGroup }
  from '../../inspection/config/FhrpRepository';
import { effectivePriority, hsrpMaxGroup } from '../../../hsrp/types';
import type { SessionParamRanges } from '../EquipmentParamResolver';
import { getHsrpAgent } from '../../../equipment/RouterServiceCapabilities';
import { iosShortInterfaceName } from '@/network/devices/inspection/InterfaceStatusView';
import type { CommandSpec } from '@/cli/CommandTable';
import {
  fhrpShowMatches, fhrpShowSpecs, HSRP_SHOW_GRAMMAR,
} from './fhrpShowFilter';
import { simulationNowMs } from '@/network/core/SystemClock';
import { toCiscoMac } from '@/network/devices/router/diag/RouterDebugService';
import { formatUptime } from './CiscoTrackCommands';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';

interface HsrpCtx {
  r(): Router;
  getSelectedInterface(): string | null;
}

function groupState(router: Router, g: HsrpGroup): string {
  const agent = getHsrpAgent(router);
  const live = agent?.getGroup(g.iface, g.group);
  if (live) {
    const s = live.state;
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  const port = router._getPortsInternal().get(g.iface);
  return port && port.getIsUp() && port.isConnected() ? 'Active' : 'Init';
}

function activeRouterLabel(router: Router, g: HsrpGroup): string {
  const agent = getHsrpAgent(router);
  const live = agent?.getGroup(g.iface, g.group);
  if (live?.state === 'active') return 'local';
  return live?.activeRouterIp ?? 'unknown';
}

function standbyRouterLabel(router: Router, g: HsrpGroup): string {
  const agent = getHsrpAgent(router);
  const live = agent?.getGroup(g.iface, g.group);
  if (live?.state === 'standby') return 'local';
  return live?.standbyRouterIp ?? 'unknown';
}

function heardFrom(g: HsrpGroup, address: string | null | undefined, priority = 0, heardMs = 0): string {
  if (!address) return '';
  const expiresIn = Math.max(0, g.holdSec * 1000 - (simulationNowMs() - heardMs)) / 1000;
  return `, priority ${priority} (expires in ${expiresIn.toFixed(3)} sec)`;
}

function shownPriority(router: Router, g: HsrpGroup): number {
  const live = getHsrpAgent(router)?.getGroup(g.iface, g.group);
  return live === undefined ? g.priority : effectivePriority(live);
}

function trackedTargetLine(router: Router, target: string): string {
  const object = router.getTrackService().get(Number(target));
  if (object !== undefined) return `Track object ${target} state ${router.getTrackService().isUp(object.id) ? 'Up' : 'Down'}`;
  const port = router.getPort(target);
  if (port !== undefined) return `Track interface ${target} state ${port.isOperationallyUp() ? 'Up' : 'Down'}`;
  return `Track object ${target} (unknown)`;
}

function renderDetail(router: Router, g: HsrpGroup): string {
  const state = groupState(router, g);
  const live = getHsrpAgent(router)?.getGroup(g.iface, g.group);
  const virtualMac = toCiscoMac(hsrpVirtualMac(g.group, g.version));
  const lines = [
    `${g.iface} - Group ${g.group}${g.version === 2 ? ' (version 2)' : ''}`,
    `  State is ${state}`,
    ...(live === undefined || live.stateChanges === 0 ? [] : [`    ${live.stateChanges} state change${live.stateChanges === 1 ? '' : 's'}, last state change ${formatUptime(simulationNowMs() - live.lastTransitionMs)}`]),
    `  Virtual IP address is ${g.vip ?? 'unknown'}`,
    `  Active virtual MAC address is ${virtualMac}${live?.state === 'active' ? '' : ' (MAC Not In Use)'}`,
    `    Local virtual MAC address is ${virtualMac} (v${g.version === 2 ? 2 : 1} default)`,
    `  Hello time ${g.helloSec} sec, hold time ${g.holdSec} sec`,
    `  ${g.preempt ? 'Preemption enabled' : 'Preemption disabled'}` +
      (g.preempt && g.preemptDelay ? `, delay min ${g.preemptDelay} secs` : ''),
    `  Active router is ${activeRouterLabel(router, g)}${heardFrom(g, live?.state === 'active' ? null : live?.activeRouterIp, live?.activeRouterPriority, live?.lastHeardActiveMs)}`,
    `  Standby router is ${standbyRouterLabel(router, g)}${heardFrom(g, live?.state === 'standby' ? null : live?.standbyRouterIp, live?.standbyRouterPriority, live?.lastHeardStandbyMs)}`,
    `  Priority ${shownPriority(router, g)} (configured ${g.priority})`,
  ];
  for (const t of g.trackDecr) {
    lines.push(`    ${trackedTargetLine(router, t.target)} decrement ${t.decrement}`);
  }
  lines.push(`  Group name is "${g.name ?? `hsrp-${iosShortInterfaceName(g.iface)}-${g.group}`}" (${g.name ? 'cfgd' : 'default'})`);
  if (g.follow) lines.push(`  Following group ${g.follow}`);
  return lines.join('\n');
}

function renderBrief(router: Router, groups: HsrpGroup[]): string {
  const rows = [
    '                     P indicates configured to preempt.',
    '                     |',
    'Interface   Grp  Pri P State    Active          Standby         Virtual IP',
  ];
  for (const g of groups) {
    const state = groupState(router, g);
    rows.push(
      // IOS abrège le nom (`Gi0/0`) dans cette vue ; le tronquer donnait
      // `GigabitEthe`, qui ne désigne aucune interface et ne se retape pas.
      `${padToWidth(iosShortInterfaceName(g.iface).slice(0, 11), 12)}${padToWidth(String(g.group), 5)}` +
      `${padToWidth(String(shownPriority(router, g)), 4)}${g.preempt ? 'P' : ' '} ` +
      `${padToWidth(state, 8)} ${padToWidth(activeRouterLabel(router, g), 15)} ` +
      `${padToWidth(standbyRouterLabel(router, g), 15)} ${g.vip ?? 'unknown'}`);
  }
  return rows.join('\n');
}

export function hsrpGroupRange(
  ctx: HsrpCtx, lireRepo: () => FhrpRepository,
): SessionParamRanges {
  return {
    rangeFor: (context) => {
      if (context.path[context.path.length - 1]?.toLowerCase() !== 'standby') return null;
      const iface = ctx.getSelectedInterface();
      if (!iface) return null;
      return [0, hsrpMaxGroup(lireRepo().interfaceVersion(iface))];
    },
  };
}

export function hsrpShowSpecs(
  ctx: HsrpCtx, lireRepo: () => FhrpRepository,
): CommandSpec[] {
  return [...fhrpShowSpecs('standby', 'Display HSRP state', HSRP_SHOW_GRAMMAR,
    () => ctx.r().getPortNames(),
    (verdict) => {
      const router = ctx.r();
      const groups = lireRepo().all()
        .filter((g) => fhrpShowMatches(g.iface, g.group, verdict));
      if (verdict.brief) return renderBrief(router, groups);
      if (!groups.length) return '';
      return groups.map((g) => renderDetail(router, g)).join('\n');
    })];
}
