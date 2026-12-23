import type { DatabaseFailure, FailureFinding, FailurePriority } from '@/database/oracle/diagnostics/FailureRegistry';
import type { DatafileInfo, IRmanOracleContext } from '../integration/IRmanOracleContext';

export interface FailureSelection {
  readonly priority?: 'ALL' | FailurePriority | 'UNKNOWN';
  readonly closed?: boolean;
  readonly ids?: readonly number[];
  readonly excluded: readonly number[];
  readonly detail: boolean;
}

export interface CorruptBlock {
  readonly fileNo: number;
  readonly block: number;
}

export interface RepairPlan {
  readonly controlFile: boolean;
  readonly restored: readonly DatafileInfo[];
  readonly recovered: readonly DatafileInfo[];
  readonly blocks: readonly CorruptBlock[];
}

export interface RepairOption {
  readonly descriptions: readonly string[];
  readonly scriptPath: string;
  readonly script: readonly string[];
  readonly offersToOpen: boolean;
}

export interface FailureAdvice {
  readonly options: readonly RepairOption[];
}

export const REPAIR_STRATEGY = 'The repair includes complete media recovery with no data loss';

const isSystem = (file: DatafileInfo): boolean => file.tablespace.toUpperCase() === 'SYSTEM';
const unavailableObjects = (tablespace: string): string => `Some objects in tablespace ${tablespace.toUpperCase()} might be unavailable`;
const CHILD_IMPACT = 'See impact for individual child failures';

export function parseFailureSelection(words: string): FailureSelection | null {
  const match = /^(?:\s*(ALL|CRITICAL|HIGH|LOW|UNKNOWN|CLOSED|\d+(?:\s*,\s*\d+)*))?(?:\s*EXCLUDE FAILURE\s+(\d+(?:\s*,\s*\d+)*))?(\s*DETAIL)?\s*$/i.exec(words);
  if (match === null) return null;
  const numbers = (list: string | undefined): number[] => (list === undefined ? [] : list.split(',').map(Number));
  const chosen = match[1]?.toUpperCase();
  const numbered = chosen !== undefined && /^\d/.test(chosen);
  return {
    ...(chosen === undefined || numbered || chosen === 'CLOSED' ? {} : { priority: chosen as FailureSelection['priority'] }),
    ...(numbered ? { ids: numbers(chosen) } : {}),
    closed: chosen === 'CLOSED',
    excluded: numbers(match[2]),
    detail: match[3] !== undefined,
  };
}

export function selectedFailures(failures: readonly DatabaseFailure[], selection: FailureSelection): DatabaseFailure[] {
  return failures.filter(failure => {
    if (selection.excluded.includes(failure.id)) return false;
    if (selection.ids !== undefined) return selection.ids.includes(failure.id);
    if (selection.closed === true || selection.priority === 'ALL') return true;
    if (selection.priority === 'UNKNOWN') return false;
    return selection.priority === undefined ? failure.priority !== 'LOW' : failure.priority === selection.priority;
  });
}

function missingControlFiles(ctx: IRmanOracleContext): string[] {
  return ctx.getInstanceState?.() === 'NOMOUNT' ? (ctx.getControlFilePaths?.() ?? []).filter(path => !ctx.vfs.fileExists(path)) : [];
}

function brokenDatafiles(ctx: IRmanOracleContext): { missing: DatafileInfo[]; stale: DatafileInfo[] } {
  if (ctx.getInstanceState?.() === 'NOMOUNT') return { missing: [], stale: [] };
  const files = ctx.getDatafiles();
  const missing = files.filter(file => !ctx.vfs.fileExists(file.path));
  const refused = ctx.getDatafilesRefusedAtOpen?.() ?? new Set<number>();
  return { missing, stale: files.filter(file => refused.has(file.fileNo) && file.needsRecovery === true && !missing.includes(file)) };
}

function corruptBlocks(ctx: IRmanOracleContext, missing: readonly DatafileInfo[]): CorruptBlock[] {
  if (ctx.getInstanceState?.() === 'NOMOUNT') return [];
  const lost = new Set(missing.map(file => file.fileNo));
  return (ctx.getBlockCorruptions?.() ?? []).filter(entry => !lost.has(entry.fileNo)).map(entry => ({ fileNo: entry.fileNo, block: entry.block ?? 1 }));
}

function objectImpact(ctx: IRmanOracleContext, entry: CorruptBlock): string {
  const segment = ctx.getSegmentAt?.(entry.fileNo, entry.block);
  return `Object ${segment?.name ?? ' '} owned by ${segment?.owner ?? ' '} might be unavailable`;
}

function datafileFindings(files: readonly DatafileInfo[], kind: string, state: string, grouped: string): FailureFinding[] {
  const system = files.filter(isSystem).map((file): FailureFinding => ({
    key: `${kind}:${file.fileNo}`, priority: 'CRITICAL', summary: `System datafile ${file.fileNo}: '${file.path}' ${state}`, impact: 'Database cannot be opened', children: [],
  }));
  const others = files.filter(file => !isSystem(file));
  if (others.length === 0) return system;
  return [...system, {
    key: kind, priority: 'HIGH', summary: grouped, impact: CHILD_IMPACT,
    children: others.map((file): FailureFinding => ({
      key: `${kind}:${file.fileNo}`, priority: 'HIGH', summary: `Datafile ${file.fileNo}: '${file.path}' ${state}`, impact: unavailableObjects(file.tablespace), children: [],
    })),
  }];
}

export function databaseFindings(ctx: IRmanOracleContext): FailureFinding[] {
  const controlFiles = missingControlFiles(ctx).map((path): FailureFinding => ({
    key: `controlfile:${path}`, priority: 'CRITICAL', summary: `Control file ${path} is missing`, impact: 'Database cannot be mounted', children: [],
  }));
  if (controlFiles.length > 0) return controlFiles;
  const { missing, stale } = brokenDatafiles(ctx);
  const blocks = corruptBlocks(ctx, missing);
  const damaged = ctx.getInstanceState?.() === 'NOMOUNT' ? [] : ctx.getDatafiles().filter(file => blocks.some(entry => entry.fileNo === file.fileNo));
  const findings = [
    ...datafileFindings(missing, 'missing', 'is missing', 'One or more non-system datafiles are missing'),
    ...datafileFindings(stale, 'stale', 'needs media recovery', 'One or more non-system datafiles need media recovery'),
    ...damaged.map((file): FailureFinding => ({
      key: `corrupt:${file.fileNo}`, priority: 'HIGH', summary: `Datafile ${file.fileNo}: '${file.path}' contains one or more corrupt blocks`, impact: unavailableObjects(file.tablespace),
      children: blocks.filter(entry => entry.fileNo === file.fileNo).map((entry): FailureFinding => ({
        key: `corrupt:${file.fileNo}:${entry.block}`, priority: 'HIGH', summary: `Block ${entry.block} in datafile ${file.fileNo}: '${file.path}' is media corrupt`,
        impact: objectImpact(ctx, entry), children: [],
      })),
    })),
  ];
  return [...findings.filter(finding => finding.priority === 'CRITICAL'), ...findings.filter(finding => finding.priority !== 'CRITICAL')];
}

export function repairPlan(ctx: IRmanOracleContext, failures: readonly DatabaseFailure[]): RepairPlan {
  const keys = new Set(failures.flatMap(failure => [failure.key, ...failure.children.map(child => child.key)]));
  const { missing, stale } = brokenDatafiles(ctx);
  return {
    controlFile: failures.some(failure => failure.key.startsWith('controlfile:')),
    restored: missing.filter(file => keys.has(`missing:${file.fileNo}`)),
    recovered: stale.filter(file => keys.has(`stale:${file.fileNo}`)),
    blocks: corruptBlocks(ctx, missing).filter(entry => keys.has(`corrupt:${entry.fileNo}`)),
  };
}

export function manualActions(ctx: IRmanOracleContext, plan: RepairPlan): string[] {
  const restoreIt = (path: string): string => `If file ${path} was unintentionally renamed or moved, restore it`;
  return [
    ...(plan.controlFile ? [
      ...missingControlFiles(ctx).map(restoreIt),
      'If this is a standby database, restore the controlfile for a standby database using RESTORE STANDBY CONTROLFILE FROM AUTOBACKUP command',
      'If this is a primary database and a standby database is available, then perform a Data Guard failover initiated from the standby',
    ] : []),
    ...plan.restored.map(file => restoreIt(file.path)),
    ...plan.recovered.map(file => `If you restored the wrong version of data file ${file.path}, then replace it with the correct one`),
  ];
}

export function repairOption(plan: RepairPlan, scriptPath: string, open: boolean): RepairOption {
  const list = (files: readonly DatafileInfo[]): string => files.map(file => file.fileNo).join(', ');
  const switched = (files: readonly DatafileInfo[], state: string): string => `sql 'alter database datafile ${list(files)} ${state}';`;
  const script = [
    ...(plan.controlFile ? ['# restore control file', 'restore controlfile from autobackup;', "sql 'alter database mount';"] : []),
    ...(plan.restored.length === 0 ? [] : [
      '# restore and recover datafile', ...(open ? [switched(plan.restored, 'offline')] : []),
      `restore ( datafile ${list(plan.restored)} );`, `recover datafile ${list(plan.restored)};`, switched(plan.restored, 'online'),
    ]),
    ...(plan.recovered.length === 0 ? [] : [
      '# recover datafile', ...(open ? [switched(plan.recovered, 'offline')] : []), `recover datafile ${list(plan.recovered)};`, switched(plan.recovered, 'online'),
    ]),
    ...(plan.blocks.length === 0 ? [] : ['# block media recovery', ...plan.blocks.map(entry => `recover datafile ${entry.fileNo} block ${entry.block};`)]),
  ];
  return {
    descriptions: [
      ...(plan.controlFile ? ['Restore a backup control file'] : []),
      ...plan.restored.map(file => `Restore and recover datafile ${file.fileNo}`),
      ...plan.recovered.map(file => `Recover datafile ${file.fileNo}`),
      ...plan.blocks.map(entry => `Perform block media recovery of block ${entry.block} in file ${entry.fileNo}`),
    ],
    scriptPath, script, offersToOpen: !open && !plan.controlFile,
  };
}
