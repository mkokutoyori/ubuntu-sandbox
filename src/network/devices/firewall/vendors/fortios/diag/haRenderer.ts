import {
  electionSentence, NO_MEMBER_USAGE,
  type HaInterfaceStats, type HaMemberUsage,
} from '../../../ha/HaTypes';
import { platformName } from './getViews';
import type { HaAgent } from '../../../ha/HaAgent';

export interface HaViewFacts {
  readonly model: string;
  readonly hostname: string;
  readonly now: number;
  readonly localStamp: (at: number) => string;
}

const MEMBER_INDENT = ' '.repeat(4);
export const ROLE_LABEL = Object.freeze({ master: 'Primary', slave: 'Secondary' });

const ROLE_WIDTH = 12;
const HOSTNAME_WIDTH = 16;
const HEARTBEAT_NETWORK = '169.254.0';

function roleLine(label: string, member: MemberView, index: number): string {
  return `${label.padEnd(ROLE_WIDTH)}: ${member.hostname.padEnd(HOSTNAME_WIDTH)}, ${member.serial}, HA cluster index = ${index}`;
}

const NO_STATE_CHANGE = 'N/A';
const STAT_INDENT = ' '.repeat(8);
const SYSTEM_USAGE_HEADING = 'System Usage stats:';
const HEARTBEAT_HEADING = 'HBDEV stats:';
const MONITORED_HEADING = 'MONDEV stats:';
const USAGE_HEADINGS: readonly string[] = Object.freeze([
  SYSTEM_USAGE_HEADING, HEARTBEAT_HEADING,
]);

function memberHeading(member: MemberView): string {
  return `${MEMBER_INDENT}${member.serial}`
    + `(updated ${member.updatedSecondsAgo} seconds ago):`;
}

function usageLine(usage: HaMemberUsage): string {
  return `${STAT_INDENT}sessions=${usage.sessions},`
    + ` average-cpu-user/nice/system/idle=${usage.cpuUser}%/${usage.cpuNice}%`
    + `/${usage.cpuSystem}%/${usage.cpuIdle}%, memory=${usage.memoryPercent}%`;
}

function interfaceLine(stats: HaInterfaceStats): string {
  return `${STAT_INDENT}${stats.iface}: physical/${stats.medium},`
    + ` ${stats.up ? 'up' : 'down'},`
    + ` rx-bytes/packets/dropped/errors=${stats.rx.bytes}/${stats.rx.packets}`
    + `/${stats.rx.dropped}/${stats.rx.errors},`
    + ` tx=${stats.tx.bytes}/${stats.tx.packets}/${stats.tx.dropped}/${stats.tx.errors}`;
}

function usageBlock(members: readonly MemberView[]): string[] {
  return [SYSTEM_USAGE_HEADING, ...members.flatMap(member =>
    [memberHeading(member), usageLine(member.usage)])];
}

function interfaceBlock(
  heading: string, members: readonly MemberView[],
  pick: (usage: HaMemberUsage) => readonly HaInterfaceStats[],
): string[] {
  if (members.every(member => pick(member.usage).length === 0)) return [];
  return [heading, ...members.flatMap(member =>
    [memberHeading(member), ...pick(member.usage).map(interfaceLine)])];
}

function stateChangeTime(ha: HaAgent, facts: HaViewFacts): string {
  const records = ha.elections();
  const last = records[records.length - 1];
  return last === undefined ? NO_STATE_CHANGE : facts.localStamp(last.at);
}

function preamble(
  ha: HaAgent, facts: HaViewFacts, mode: string, uptimeMs: number,
): string[] {
  const config = ha.getConfiguration();
  return [
    'HA Health Status: OK',
    `Model: ${platformName(facts.model)}`,
    `Mode: ${mode}`,
    `Group Name: ${config.groupName}`.trimEnd(),
    `Group ID: ${config.groupId}`,
    'Debug: 0',
    `Cluster Uptime: ${formatUptime(uptimeMs)}`,
    `Cluster state change time: ${stateChangeTime(ha, facts)}`,
  ];
}

function pickupLines(ha: HaAgent): string[] {
  const config = ha.getConfiguration();
  return [
    `ses_pickup: ${config.sessionPickup ? `enable, ses_pickup_delay=${config.pickupDelayed ? 'enable' : 'disable'}` : 'disable'}`,
    `override: ${config.override ? 'enable' : 'disable'}`,
  ];
}

export function renderHaStatus(ha: HaAgent, facts: HaViewFacts): string {
  const config = ha.getConfiguration();
  if (config.mode === 'standalone') {
    return [
      ...preamble(ha, facts, 'Standalone', 0),
      ...pickupLines(ha),
      ...USAGE_HEADINGS,
      'number of member: 0',
      'number of vcluster: 0',
    ].join('\n');
  }

  const lines = [
    ...preamble(ha, facts, `HA ${config.mode.toUpperCase()}`, ha.uptimeMs()),
    `${ROLE_LABEL.master} selected using:`,
  ];

  for (const record of ha.elections()) {
    lines.push(`${MEMBER_INDENT}<${electionStamp(facts.localStamp(record.at))}>`
      + ` ${electionSentence(record)}`);
  }

  lines.push(...pickupLines(ha), 'Configuration Status:');

  for (const member of members(ha)) {
    lines.push(`${memberHeading(member)} ${member.sync}`);
  }

  const vus = members(ha);
  lines.push(
    ...usageBlock(vus),
    ...interfaceBlock(HEARTBEAT_HEADING, vus, usage => usage.heartbeat),
    ...interfaceBlock(MONITORED_HEADING, vus, usage => usage.monitored),
  );

  const bySerial = vus.map(member => member.serial).sort().reverse();
  const labelOf = (member: MemberView): string => (member.role === 'master' ? ROLE_LABEL.master : ROLE_LABEL.slave);
  const operating = [...vus].sort((left, right) => Number(right.role === 'master') - Number(left.role === 'master'));
  const primary = operating[0];
  lines.push(
    ...vus.map(member => roleLine(labelOf(member), member, bySerial.indexOf(member.serial))),
    'number of vcluster: 1',
    `vcluster 1: ${ha.role() === 'master' ? 'work' : 'standby'} ${HEARTBEAT_NETWORK}.${bySerial.indexOf(primary.serial) + 1}`,
    ...vus.map(member => `${labelOf(member)}: ${member.serial}, HA operating index = ${operating.indexOf(member)}`),
  );

  return lines.join('\n');
}

function electionStamp(localStamp: string): string {
  return localStamp.replace(/-/g, '/');
}

export function renderStandaloneHaDebug(): string {
  return [
    'HA information', 'Statistics', '\ttraffic.local = s:0 p:0 b:0', '\ttraffic.total = s:0 p:0 b:0', '\tactivity.ha_id_changes = 2', '\tactivity.fdb  = c:0 q:0', '',
    'Model=80001, Mode=0 Group=0 Debug=0', 'nvcluster=0, ses_pickup=0, delay=0', '',
    '[Debug_Zone HA information]', 'HA group member information: is_manage_primary=1.', '',
    '[Kernel HA information]Silent vcluster bitmap=00000000000000000000000000000000',
  ].join('\n');
}

export function renderHaChecksum(ha: HaAgent): string {
  const rows = [
    { serial: ha.serial(), digest: ha.configurationDigest() },
    ...ha.knownPeers().map(peer => ({
      serial: peer.serial, digest: peer.configurationDigest,
    })),
  ].sort((left, right) => (left.serial < right.serial ? -1 : 1));

  return rows.map(row => `${row.serial}: ${row.digest}`).join('\n');
}

interface MemberView {
  readonly serial: string;
  readonly hostname: string;
  readonly role: string;
  readonly sync: string;
  readonly usage: HaMemberUsage;
  readonly updatedSecondsAgo: number;
}

function members(ha: HaAgent): readonly MemberView[] {
  const own: MemberView = {
    serial: ha.serial(),
    hostname: ha.hostname(),
    role: ha.role(),
    sync: 'in-sync',
    usage: ha.localUsage(),
    updatedSecondsAgo: 0,
  };
  const digest = ha.configurationDigest();
  const peers = ha.knownPeers().map(peer => ({
    serial: peer.serial,
    hostname: peer.hostname,
    role: peer.role,
    sync: peer.configurationDigest === digest ? 'in-sync' : 'out-of-sync',
    usage: peer.usage ?? NO_MEMBER_USAGE,
    updatedSecondsAgo: ha.secondsSinceSeen(peer.serial),
  }));
  return [own, ...peers];
}

export function renderHaChecksumCluster(ha: HaAgent): string {
  const blocks = members(ha)
    .slice()
    .sort((left, right) => (left.role === 'master' ? -1 : right.role === 'master' ? 1 : 0))
    .map(member => {
      const primary = member.role === 'master' ? 1 : 0;
      const digest = member.serial === ha.serial()
        ? ha.configurationDigest()
        : ha.knownPeers().find(peer => peer.serial === member.serial)?.configurationDigest ?? '';
      return [
        `================== ${member.serial} ==================`,
        `is_manage_primary()=${primary}, is_root_primary()=${primary}`,
        'debugzone',
        `global: ${digest}`,
        `root: ${digest}`,
        `all: ${digest}`,
        'checksum',
        `global: ${digest}`,
        `root: ${digest}`,
        `all: ${digest}`,
      ].join('\n');
    });
  return blocks.join('\n');
}

function formatUptime(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return `${days} days ${hours}h:${minutes}m:${seconds % 60}s`;
}
