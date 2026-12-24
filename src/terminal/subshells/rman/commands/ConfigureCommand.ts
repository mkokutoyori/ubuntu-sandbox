/**
 * ConfigureCommand — parses CONFIGURE clauses and mutates the live
 * RmanConfig owned by the session.
 *
 * Supported forms (case-insensitive):
 *   CONFIGURE RETENTION POLICY TO REDUNDANCY <n>
 *   CONFIGURE RETENTION POLICY TO RECOVERY WINDOW OF <n> DAYS
 *   CONFIGURE RETENTION POLICY TO NONE
 *   CONFIGURE CONTROLFILE AUTOBACKUP ON|OFF
 *   CONFIGURE DEVICE TYPE DISK PARALLELISM <n>
 *   CONFIGURE DEFAULT DEVICE TYPE TO DISK|SBT
 *   CONFIGURE BACKUP OPTIMIZATION ON|OFF
 *   CONFIGURE MAXSETSIZE TO UNLIMITED|<n>[KMGT]
 *   CONFIGURE COMPRESSION ALGORITHM '<BASIC|LOW|MEDIUM|HIGH>'
 *   CONFIGURE ENCRYPTION FOR DATABASE ON|OFF
 *
 * Returns ok(string[]) with a single Oracle-style "new RMAN
 * configuration parameters are successfully stored" message; the
 * actual SHOW ALL line update happens via the live snapshot.
 */

import { parseDeletionRule } from '../policy/archivedLogDeletionPolicy';
import { ok, err, type Result } from '../core/Result';
import { configureSyntaxError, unknownWordSyntaxError } from '../core/storedScriptSyntax';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { RedundancyPolicy } from '../policy/RedundancyPolicy';
import { RecoveryWindowPolicy } from '../policy/RecoveryWindowPolicy';
import { NonePolicy } from '../policy/NonePolicy';
import { COMPRESSION_ALGORITHMS, DEFAULT_OUTPUT_KEPT_DAYS, type ConfigDelta, type RmanConfig } from '../session/RmanConfig';
import { ORACLE_CONFIG, ORACLE_ERRORS } from '@/database/oracle/OracleConfig';
import { unknownTargetFailure } from '../core/unknownTarget';
import { RMAN_ERRORS, rmanFailure, rmanMessage, rmanStack } from '../core/RmanMessages';
import { TAPE, configurationLines, DEFAULT_MARK, recordKey, type ConfiguredScope } from '../core/configurationLines';
import { formatFailureTime, rmanWall } from '../core/pureUtils';

const SET_SCOPES: ReadonlyArray<readonly [RegExp, ConfiguredScope]> = [
  [/^RETENTION POLICY\b/, 'RETENTION_POLICY'],
  [/^BACKUP OPTIMIZATION\b/, 'BACKUP_OPTIMIZATION'],
  [/^DEFAULT DEVICE TYPE\b/, 'DEFAULT_DEVICE_TYPE'],
  [/^CONTROLFILE AUTOBACKUP FORMAT\b/, 'CONTROLFILE_AUTOBACKUP_FORMAT'],
  [/^CONTROLFILE AUTOBACKUP\b/, 'CONTROLFILE_AUTOBACKUP'],
  [/^DEVICE TYPE\b/, 'DEVICE_TYPE'],
  [/^DATAFILE BACKUP COPIES\b/, 'DATAFILE_BACKUP_COPIES'],
  [/^ARCHIVELOG BACKUP COPIES\b/, 'ARCHIVELOG_BACKUP_COPIES'],
  [/^MAXSETSIZE\b/, 'MAXSETSIZE'],
  [/^ENCRYPTION FOR DATABASE\b/, 'ENCRYPTION_FOR_DATABASE'],
  [/^ENCRYPTION ALGORITHM\b/, 'ENCRYPTION_ALGORITHM'],
  [/^COMPRESSION ALGORITHM\b/, 'COMPRESSION_ALGORITHM'],
  [/^RMAN OUTPUT\b/, 'RMAN_OUTPUT'],
  [/^ARCHIVELOG DELETION POLICY\b/, 'ARCHIVELOG_DELETION_POLICY'],
  [/^SNAPSHOT CONTROLFILE NAME\b/, 'SNAPSHOT_CONTROLFILE'],
  [/^AUXNAME\b/, 'AUXNAME'],
  [/^DB_UNIQUE_NAME\b/, 'DB_UNIQUE_NAME'],
];

const selectorOf = (device: string): string => (device.toUpperCase() === 'SBT' ? TAPE : '');

const RESETS: ReadonlyArray<readonly [RegExp, (cfg: RmanConfig) => ConfigDelta, string?]> = [
  [/^RETENTION POLICY CLEAR$/, cfg => cfg.setRetentionPolicy(new RedundancyPolicy(1))],
  [/^BACKUP OPTIMIZATION CLEAR$/, cfg => cfg.setBackupOptimization(false)],
  [/^DEFAULT DEVICE TYPE CLEAR$/, cfg => cfg.setDefaultDeviceType('DISK')],
  [/^CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK CLEAR$/, cfg => cfg.setControlfileAutobackupFormat('%F')],
  [/^CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE SBT CLEAR$/, cfg => cfg.setTapeSetting('autobackupFormat', '%F'), TAPE],
  [/^CONTROLFILE AUTOBACKUP CLEAR$/, cfg => cfg.setControlfileAutobackup(cfg.snapshot().controlfileAutobackupDefault)],
  [/^DEVICE TYPE SBT CLEAR$/, cfg => cfg.setTapeDevice(null), TAPE],
  [/^DEVICE TYPE DISK CLEAR$/, cfg => { cfg.setDefaultBackupType('BACKUPSET'); cfg.setBackupTypeFirst(false); return cfg.setDeviceParallelism(1); }, 'DISK'],
  [/^DATAFILE BACKUP COPIES FOR DEVICE TYPE DISK CLEAR$/, cfg => cfg.setDatafileBackupCopies(1)],
  [/^DATAFILE BACKUP COPIES FOR DEVICE TYPE SBT CLEAR$/, cfg => cfg.setTapeSetting('datafileBackupCopies', 1), TAPE],
  [/^ARCHIVELOG BACKUP COPIES FOR DEVICE TYPE DISK CLEAR$/, cfg => cfg.setArchivelogBackupCopies(1)],
  [/^ARCHIVELOG BACKUP COPIES FOR DEVICE TYPE SBT CLEAR$/, cfg => cfg.setTapeSetting('archivelogBackupCopies', 1), TAPE],
  [/^MAXSETSIZE CLEAR$/, cfg => cfg.setMaxSetSize('UNLIMITED')],
  [/^ENCRYPTION FOR DATABASE CLEAR$/, cfg => cfg.setEncryptionForDatabase(false)],
  [/^ENCRYPTION ALGORITHM CLEAR$/, cfg => cfg.setEncryptionAlgorithm('AES128')],
  [/^COMPRESSION ALGORITHM CLEAR$/, cfg => cfg.setCompressionAlgorithm('BASIC')],
  [/^RMAN OUTPUT CLEAR$/, cfg => cfg.setOutputKeptDays(DEFAULT_OUTPUT_KEPT_DAYS)],
  [/^ARCHIVELOG DELETION POLICY CLEAR$/, cfg => cfg.setArchivelogDeletionPolicy('NONE')],
  [/^SNAPSHOT CONTROLFILE NAME CLEAR$/, cfg => cfg.setSnapshotControlfile(undefined)],
];

const MAXSETSIZE_UNITS: Readonly<Record<string, number>> = { '': 1, K: 1024, M: 1024 ** 2, G: 1024 ** 3, T: 1024 ** 4 };
const MAXSETSIZE_MIN = 1024;
const MAXSETSIZE_MAX = 2048 * 1024 ** 3;

const plain = (text: string): string => text.replace(DEFAULT_MARK, '').replace(/ ;$/, ';');

export class ConfigureCommand implements IRmanCommand<string[]> {
  readonly name = 'CONFIGURE';

  execute(args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    const text = (args[0] ?? '').trim();
    const upper = text.toUpperCase();
    const cfg = cmdCtx.config;
    if (!cfg) {
      return err(rmanFailure(RMAN_ERRORS.RMAN_00558_CONFIGURE_SCOPE));
    }
    const failure = (message: string): Result<string[], RmanError> => err(rmanStack(
      rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'configure', formatFailureTime(rmanWall(cmdCtx.ctx))), message));
    const before = configurationLines(cmdCtx);

    if (/^DEVICE TYPE (?!DISK\b|SBT\b)\w+ CLEAR$/.test(upper)) return ok(['RMAN configuration parameters are successfully reset to default value']);

    for (const [pattern, reset, selector] of RESETS) {
      if (!pattern.test(upper)) continue;
      const scope = SET_SCOPES.find(([scopePattern]) => scopePattern.test(upper))?.[1];
      const record = scope === undefined ? undefined : recordKey(scope, selector);
      const old = record !== undefined && cfg.isRecorded(record) ? before.find(entry => entry.record === record) : undefined;
      reset(cfg);
      if (record !== undefined) cfg.eraseRecord(record);
      return ok([...(old === undefined ? [] : ['old RMAN configuration parameters:', plain(old.text)]), 'RMAN configuration parameters are successfully reset to default value']);
    }

    let delta: ConfigDelta | null = null;
    let scope: ConfiguredScope | undefined = SET_SCOPES.find(([pattern]) => pattern.test(upper))?.[1];
    let notes: string[] | null = null;
    let selector = '';

    // RETENTION POLICY ──────────────────────────────────────────────
    const mRed = upper.match(/^RETENTION POLICY TO REDUNDANCY (\d+)$/);
    if (mRed) {
      const n = parseInt(mRed[1], 10);
      if (n < 1) return failure(RMAN_ERRORS.RMAN_06532);
      delta = cfg.setRetentionPolicy(new RedundancyPolicy(n));
    }
    const mWin = upper.match(/^RETENTION POLICY TO RECOVERY WINDOW OF (\d+) DAYS?$/);
    if (mWin) {
      const d = parseInt(mWin[1], 10);
      if (d < 1) return failure(RMAN_ERRORS.RMAN_06621);
      delta = cfg.setRetentionPolicy(new RecoveryWindowPolicy(d));
    }
    if (upper === 'RETENTION POLICY TO NONE') {
      delta = cfg.setRetentionPolicy(new NonePolicy());
    }
    // CONTROLFILE AUTOBACKUP ────────────────────────────────────────
    if (upper === 'CONTROLFILE AUTOBACKUP ON')  delta = cfg.setControlfileAutobackup(true);
    if (upper === 'CONTROLFILE AUTOBACKUP OFF') delta = cfg.setControlfileAutobackup(false);
    const mCfFmt = text.match(/^CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE (DISK|SBT) TO '([^']+)'$/i);
    if (mCfFmt && !mCfFmt[2].includes('%F')) return failure(rmanMessage(RMAN_ERRORS.RMAN_06492, mCfFmt[2]));
    if (mCfFmt) {
      selector = selectorOf(mCfFmt[1]);
      delta = selector === TAPE ? cfg.setTapeSetting('autobackupFormat', mCfFmt[2]) : cfg.setControlfileAutobackupFormat(mCfFmt[2]);
    }
    // DEVICE TYPE PARALLELISM ───────────────────────────────────────
    const mPar = upper.match(/^DEVICE TYPE DISK(?: PARALLELISM (\d+))?(?: BACKUP TYPE TO (BACKUPSET|COMPRESSED BACKUPSET|COPY))?(?: PARALLELISM (\d+))?$/);
    if (mPar && (mPar[1] !== undefined || mPar[2] !== undefined || mPar[3] !== undefined) && !(mPar[1] !== undefined && mPar[3] !== undefined)) {
      const requested = mPar[1] ?? mPar[3];
      const n = requested === undefined ? cfg.snapshot().deviceParallelism : parseInt(requested, 10);
      if (n < 1 || n > 254) return failure(rmanMessage(RMAN_ERRORS.RMAN_06475, n));
      delta = cfg.setDeviceParallelism(n);
      selector = 'DISK';
      if (mPar[2]) cfg.setDefaultBackupType(mPar[2] as 'BACKUPSET' | 'COMPRESSED BACKUPSET' | 'COPY');
      cfg.setBackupTypeFirst(mPar[1] === undefined && mPar[2] !== undefined);
    }
    const mTape = upper.match(/^DEVICE TYPE SBT(?:_TAPE)?(?: PARALLELISM (\d+))?(?: BACKUP TYPE TO (BACKUPSET|COMPRESSED BACKUPSET|COPY))?(?: PARALLELISM (\d+))?$/);
    if (mTape && (mTape[1] !== undefined || mTape[2] !== undefined || mTape[3] !== undefined) && !(mTape[1] !== undefined && mTape[3] !== undefined)) {
      const kept = cfg.snapshot().tapeDevice;
      const requested = mTape[1] ?? mTape[3];
      const n = requested === undefined ? (kept?.parallelism ?? 1) : parseInt(requested, 10);
      if (n < 1 || n > 254) return failure(rmanMessage(RMAN_ERRORS.RMAN_06475, n));
      selector = TAPE;
      delta = cfg.setTapeDevice({ parallelism: n, backupType: (mTape[2] as 'BACKUPSET' | 'COMPRESSED BACKUPSET' | 'COPY' | undefined) ?? kept?.backupType ?? 'BACKUPSET', backupTypeFirst: mTape[1] === undefined && mTape[2] !== undefined });
    }
    const mChannel = text.match(/^CHANNEL(?:\s+(\d+))?\s+DEVICE TYPE\s+(DISK|SBT)\b\s*(.*)$/i);
    if (mChannel) {
      const number = mChannel[1] ?? '';
      const onTape = selectorOf(mChannel[2]) === TAPE;
      selector = [selectorOf(mChannel[2]), number].filter(part => part !== '').join(' ');
      const rest = mChannel[3].trim();
      const format = rest.match(/\bFORMAT\s+'([^']+)'/i);
      if (/^CLEAR$/i.test(rest)) {
        const previous = before.filter(entry => entry.record === recordKey('CHANNEL', selector));
        delta = onTape ? cfg.setTapeChannelOptions(number, undefined) : cfg.clearChannel(number);
        cfg.eraseRecord(recordKey('CHANNEL', selector));
        notes = [...previous.flatMap(entry => ['old RMAN configuration parameters:', plain(entry.text)]), 'old RMAN configuration parameters are successfully deleted'];
      }
      else {
        if (!onTape && number === '') cfg.setChannelFormat(format?.[1]);
        const kept = (!onTape && number === '' && format ? rest.replace(format[0], '') : rest).replace(/\s+/g, ' ').trim().replace(/'[^']*'|[A-Za-z_]+/g, word => word.startsWith("'") ? word : word.toUpperCase());
        delta = onTape ? cfg.setTapeChannelOptions(number, kept) : cfg.setChannelOptions(number, kept);
      }
    }
    // BACKUP COPIES ────────────────────────────────────────────────
    const mDfC = upper.match(/^DATAFILE BACKUP COPIES FOR DEVICE TYPE (DISK|SBT) TO (\d+)$/);
    if (mDfC) {
      const n = parseInt(mDfC[2], 10);
      if (n < 1 || n > 4) return failure(rmanMessage(RMAN_ERRORS.RMAN_06411, n));
      selector = selectorOf(mDfC[1]);
      delta = selector === TAPE ? cfg.setTapeSetting('datafileBackupCopies', n) : cfg.setDatafileBackupCopies(n);
    }
    const mArC = upper.match(/^ARCHIVELOG BACKUP COPIES FOR DEVICE TYPE (DISK|SBT) TO (\d+)$/);
    if (mArC) {
      const n = parseInt(mArC[2], 10);
      if (n < 1 || n > 4) return failure(rmanMessage(RMAN_ERRORS.RMAN_06411, n));
      selector = selectorOf(mArC[1]);
      delta = selector === TAPE ? cfg.setTapeSetting('archivelogBackupCopies', n) : cfg.setArchivelogBackupCopies(n);
    }
    const keptDays = /^RMAN OUTPUT TO KEEP FOR (\d+) DAYS$/.exec(upper)?.[1];
    if (keptDays !== undefined) {
      delta = cfg.setOutputKeptDays(Number(keptDays));
      cmdCtx.ctx.expireRmanOutput?.(Number(keptDays));
    }
    // ARCHIVELOG DELETION POLICY ────────────────────────────────────
    if (upper === 'ARCHIVELOG DELETION POLICY TO NONE')
      delta = cfg.setArchivelogDeletionPolicy('NONE');
    const deletionRule = parseDeletionRule(/^ARCHIVELOG DELETION POLICY TO (.+)$/.exec(upper)?.[1]);
    if (deletionRule !== null) delta = cfg.setArchivelogDeletionPolicy(deletionRule.text);
    // ENCRYPTION ALGORITHM ──────────────────────────────────────────
    const mEncAlg = text.match(/^ENCRYPTION ALGORITHM '([^']*)'$/i);
    if (mEncAlg && !['AES128', 'AES192', 'AES256'].includes(mEncAlg[1])) return failure(RMAN_ERRORS.RMAN_06763);
    if (mEncAlg) delta = cfg.setEncryptionAlgorithm(mEncAlg[1] as 'AES128' | 'AES192' | 'AES256');
    // EXCLUDE FOR TABLESPACE ────────────────────────────────────────
    //   CONFIGURE EXCLUDE FOR TABLESPACE <name>
    //   CONFIGURE EXCLUDE FOR TABLESPACE <name> CLEAR
    const mExcAdd = upper.match(/^EXCLUDE FOR TABLESPACE (\S+)$/);
    if (mExcAdd) {
      const unknown = unknownTargetFailure(cmdCtx.ctx.getDatafiles(), { tablespace: mExcAdd[1] }, [rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'configure', formatFailureTime(rmanWall(cmdCtx.ctx)))]);
      if (unknown !== null) return err(unknown);
      delta = cfg.addExcludedTablespace(mExcAdd[1]);
      notes = [`Tablespace ${mExcAdd[1]} will be excluded from future whole database backups`, 'new RMAN configuration parameters are successfully stored'];
    }
    const mExcRem = upper.match(/^EXCLUDE FOR TABLESPACE (\S+) CLEAR$/);
    if (mExcRem) {
      delta = cfg.removeExcludedTablespace(mExcRem[1]);
      notes = [`Tablespace ${mExcRem[1]} will be included in future whole database backups`, 'old RMAN configuration parameters are successfully deleted'];
    }
    const mAux = text.match(/^AUXNAME FOR DATAFILE (\d+|'[^']+') (?:TO '([^']*)'|(CLEAR)|TO (NULL))$/i);
    if (mAux) {
      const failedAt = rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'configure', formatFailureTime(rmanWall(cmdCtx.ctx)));
      const byName = mAux[1].startsWith("'") ? mAux[1].slice(1, -1) : undefined;
      const resolvedName = byName === undefined ? undefined : byName.startsWith('/') ? byName : `${ORACLE_CONFIG.DBS_DIR}/${byName}`;
      const named = resolvedName === undefined ? undefined : cmdCtx.ctx.getDatafiles().find(file => file.path === resolvedName);
      if (resolvedName !== undefined && named === undefined) return err(rmanStack(failedAt, rmanMessage(RMAN_ERRORS.RMAN_06010, resolvedName)));
      const fileNo = named?.fileNo ?? Number(mAux[1]);
      const unknown = unknownTargetFailure(cmdCtx.ctx.getDatafiles(), { fileNo: String(fileNo) }, [failedAt]);
      if (unknown !== null) return err(unknown);
      const name = mAux[2];
      delta = cfg.setAuxname(fileNo, name);
      notes = name === undefined
        ? ['old RMAN configuration parameters are successfully deleted']
        : [`auxiliary name for datafile ${fileNo} set to: ${name}`, 'new RMAN configuration parameters are successfully stored'];
    }
    // DEFAULT DEVICE TYPE ───────────────────────────────────────────
    const mDefDev = upper.match(/^DEFAULT DEVICE TYPE TO ([A-Z_]\w*)$/);
    if (mDefDev) delta = cfg.setDefaultDeviceType(mDefDev[1] === 'SBT_TAPE' ? 'SBT' : mDefDev[1]);
    const mDbName = text.match(/^DB_UNIQUE_NAME\s+'([^']+)'\s+CONNECT\s+IDENTIFIER\s+'([^']+)'$/i);
    if (mDbName) {
      delta = cfg.setDbUniqueName(mDbName[1], mDbName[2]);
      selector = mDbName[1];
    }
    const mDbClear = text.match(/^DB_UNIQUE_NAME\s+'([^']+)'\s+CLEAR$/i);
    if (mDbClear) {
      const previous = before.filter(entry => entry.scope === 'DB_UNIQUE_NAME' && entry.text.startsWith(`CONFIGURE DB_UNIQUE_NAME '${mDbClear[1]}' `));
      delta = cfg.clearDbUniqueName(mDbClear[1]);
      cfg.eraseRecord(recordKey('DB_UNIQUE_NAME', mDbClear[1]));
      notes = [...previous.flatMap(entry => ['old RMAN configuration parameters:', plain(entry.text)]), 'old RMAN configuration parameters are successfully deleted'];
    }
    // BACKUP OPTIMIZATION ───────────────────────────────────────────
    if (upper === 'BACKUP OPTIMIZATION ON')  delta = cfg.setBackupOptimization(true);
    if (upper === 'BACKUP OPTIMIZATION OFF') delta = cfg.setBackupOptimization(false);
    // MAXSETSIZE ────────────────────────────────────────────────────
    const mMax = upper.match(/^MAXSETSIZE TO (UNLIMITED|\d+[KMGT]?)$/);
    if (mMax) {
      const size = /^(\d+)([KMGT]?)$/.exec(mMax[1]);
      const bytes = size === null ? Infinity : Number(size[1]) * MAXSETSIZE_UNITS[size[2]];
      if (size !== null && (bytes < MAXSETSIZE_MIN || bytes > MAXSETSIZE_MAX)) return failure(RMAN_ERRORS.RMAN_06192);
      delta = cfg.setMaxSetSize(mMax[1]);
    }
    // COMPRESSION ALGORITHM ─────────────────────────────────────────
    const mComp = text.match(/^COMPRESSION ALGORITHM '([^']*)'(?:\s+AS OF RELEASE '([^']*)')?(?:\s+OPTIMIZE FOR LOAD (TRUE|FALSE))?$/i);
    if (mComp && !COMPRESSION_ALGORITHMS.includes(mComp[1].toUpperCase())) return failure(rmanMessage(RMAN_ERRORS.RMAN_06806, mComp[1], mComp[2] ?? 'DEFAULT'));
    if (mComp) delta = cfg.setCompressionAlgorithm(mComp[1], (mComp[3] ?? 'TRUE').toUpperCase() === 'TRUE');
    // SNAPSHOT CONTROLFILE NAME ─────────────────────────────────────
    if (/^SNAPSHOT CONTROLFILE NAME TO ''$/i.test(text)) return failure(ORACLE_ERRORS.ORA_07202);
    const mSnap = text.match(/^SNAPSHOT CONTROLFILE NAME TO '([^']+)'$/i);
    if (mSnap) delta = cfg.setSnapshotControlfile(mSnap[1]);
    // ENCRYPTION FOR DATABASE ───────────────────────────────────────
    if (upper === 'ENCRYPTION FOR DATABASE ON')  delta = cfg.setEncryptionForDatabase(true);
    if (upper === 'ENCRYPTION FOR DATABASE OFF') delta = cfg.setEncryptionForDatabase(false);

    if (!delta) {
      return err(configureSyntaxError(`CONFIGURE ${text}`) ?? unknownWordSyntaxError(`CONFIGURE ${text}`) ?? rmanFailure(RMAN_ERRORS.RMAN_01009_CONFIGURE_CLAUSE, text));
    }

    cmdCtx.bus.emit({
      type: 'CONFIG_CHANGED', key: delta.key,
      oldValue: delta.oldValue, newValue: delta.newValue,
    });
    if (notes !== null) return ok(notes);
    if (scope === undefined) scope = 'CHANNEL';
    const record = recordKey(scope, selector);
    const previous = cfg.isRecorded(record) ? before.filter(entry => entry.record === record) : [];
    if (configurationLines(cmdCtx).some(entry => entry.record === record)) cfg.storeRecord(record);
    else cfg.eraseRecord(record);
    const current = configurationLines(cmdCtx).filter(entry => entry.record === record);
    return ok([
      ...previous.flatMap(entry => ['old RMAN configuration parameters:', plain(entry.text)]),
      'new RMAN configuration parameters:',
      ...current.map(entry => plain(entry.text)),
      'new RMAN configuration parameters are successfully stored',
      ...(deletionRule !== null && deletionRule.standby !== null && cmdCtx.ctx.hasStandbyFor?.(deletionRule.standby) === false ? [RMAN_ERRORS.RMAN_08591] : []),
    ]);
  }
}
