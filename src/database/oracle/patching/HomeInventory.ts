import { ORACLE_CONFIG } from '../OracleConfig';
import { BANNER_TIME_FORMAT } from '../time/OracleHostClock';
import { renderDateFormat } from '../functions/dateFormatModel';
import installedPatches from './installedPatches19c.json';

export interface InstalledPatch {
  readonly id: number;
  readonly uniqueId: number;
  readonly appliedOn: string;
  readonly createdOn: string;
  readonly description: string;
  readonly registered: string;
  readonly traits: readonly string[];
  readonly bugsFixed: readonly (readonly [id: number, title: string])[];
}

export const INSTALLED_PATCHES: readonly InstalledPatch[] = installedPatches as unknown as readonly InstalledPatch[];

export const RELEASE_UPDATE = {
  patch: INSTALLED_PATCHES.find(({ description }) => description.startsWith('Database Release Update'))!,
  version: '19.3.0.0.0',
  build: '190410122720',
  sourceVersion: '19.1.0.0.0',
  sourceDescription: 'Feature Release',
  buildLabel: 'RDBMS_19.3.0.0.0DBRU_LINUX.X64_190417',
} as const;

export const OPATCH_VERSION = '12.2.0.1.17';
export const OUI_VERSION = '12.2.0.7.0';
export const CENTRAL_INVENTORY = `${ORACLE_CONFIG.BASE.replace(/\/[^/]+$/, '')}/oraInventory`;
export const INVENTORY_POINTER = `${ORACLE_CONFIG.HOME}/oraInst.loc`;
export const INVENTORY_POINTER_TEXT = `inventory_loc=${CENTRAL_INVENTORY}\ninst_group=oinstall\n`;
export const OPATCH_LOGS = `${ORACLE_CONFIG.HOME}/cfgtoollogs/opatch`;
export const SQLPATCH_LOGS = `${ORACLE_CONFIG.BASE}/cfgtoollogs/sqlpatch`;

export interface PatchingRun {
  readonly output: string;
  readonly exitCode: number;
}

export interface PatchingHost {
  readonly hostname: string;
  now(): Date;
  append(path: string, text: string): void;
}

const two = (value: number): string => String(value).padStart(2, '0');

export function appliedStamp(at: Date): string {
  return renderDateFormat(at, 'DD-MON-RR HH.MI.SS.FF6 AM');
}

export function bannerOf(at: Date): string {
  return renderDateFormat(at, BANNER_TIME_FORMAT, 'timestamp').replace(/ {2,}/g, ' ');
}

export function dayOf(at: Date, separator: string): string {
  return [at.getUTCFullYear(), two(at.getUTCMonth() + 1), two(at.getUTCDate())].join(separator);
}

export function timeOf(at: Date, separator: string): string {
  return [at.getUTCHours(), at.getUTCMinutes(), at.getUTCSeconds()].map(two).join(separator);
}
