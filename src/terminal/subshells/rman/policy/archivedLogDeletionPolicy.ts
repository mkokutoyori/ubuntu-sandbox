import type { StandbyCriterion } from '@/database/oracle/dataguard/StandbyContact';
import type { RmanConfigSnapshot } from '../session/RmanConfig';
import { timesBackedUp, type BackedUpArchivedLog, type RangedArchivedLog } from '../core/archivedLogRange';
import { RMAN_ERRORS, rmanMessage } from '../core/RmanMessages';

export interface BackedUpCriterion {
  readonly backups: number;
  readonly device: 'DISK' | 'SBT';
}

export interface ArchivedLogDeletionRule {
  readonly text: string;
  readonly backedUp: BackedUpCriterion | null;
  readonly standby: StandbyCriterion | null;
}

type DeletableLog = RangedArchivedLog & { readonly unmetByStandbys?: ReadonlyArray<StandbyCriterion> };

type BackupSetView = { type: string; deviceType?: string; archivedLogs?: ReadonlyArray<BackedUpArchivedLog> };

const BACKED_UP = String.raw`BACKED UP (\d+) TIMES TO (?:DEVICE TYPE )?'?(DISK|SBT)(?:_TAPE)?'?`;
const ON_STANDBY = String.raw`((?:APPLIED ON|SHIPPED TO)(?: ALL)? STANDBY)`;
const RULE = new RegExp(`^(?:${BACKED_UP}(?: ${ON_STANDBY})?|${ON_STANDBY}(?: ${BACKED_UP})?)$`, 'i');

export function parseDeletionRule(clause: string | undefined): ArchivedLogDeletionRule | null {
  const match = RULE.exec((clause ?? '').trim().replace(/\s+/g, ' '));
  if (match === null) return null;
  const times = match[1] ?? match[5];
  const device = (match[2] ?? match[6])?.toUpperCase() === 'SBT' ? 'SBT' : 'DISK';
  const standby = (match[3] ?? match[4])?.toUpperCase() as StandbyCriterion | undefined;
  const backedUp = times === undefined ? null : { backups: Number(times), device } as const;
  const backedUpText = backedUp === null ? [] : [`BACKED UP ${backedUp.backups} TIMES TO ${device === 'DISK' ? 'DISK' : "'SBT_TAPE'"}`];
  const standbyText = standby === undefined ? [] : [standby];
  return { backedUp, standby: standby ?? null, text: (match[1] === undefined ? [...standbyText, ...backedUpText] : [...backedUpText, ...standbyText]).join(' ') };
}

export function archivedLogDeletionRule(config: RmanConfigSnapshot | undefined): ArchivedLogDeletionRule | null {
  return parseDeletionRule(config?.archivelogDeletionPolicy);
}

const missesStandby = ({ standby }: ArchivedLogDeletionRule, log: DeletableLog): boolean => standby !== null && log.unmetByStandbys?.includes(standby) === true;

export function deletionPolicyAllows(rule: ArchivedLogDeletionRule | null, sets: ReadonlyArray<BackupSetView>, log: DeletableLog): boolean {
  if (rule === null) return true;
  if (missesStandby(rule, log)) return false;
  return rule.backedUp === null || timesBackedUp(sets, log, rule.backedUp.device) >= rule.backedUp.backups;
}

export function archivedLogKeptLines(rule: ArchivedLogDeletionRule | null, log: DeletableLog & { readonly path: string }): string[] {
  const awaited = rule !== null && missesStandby(rule, log) ? rule.standby : null;
  const reason = awaited === null ? RMAN_ERRORS.RMAN_08138 : awaited.startsWith('APPLIED') ? RMAN_ERRORS.RMAN_08120 : RMAN_ERRORS.RMAN_08137;
  return [reason, rmanMessage(RMAN_ERRORS.RMAN_08515, log.path, log.thread, log.sequence)];
}
