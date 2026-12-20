/**
 * Recovery-catalog DDL, against the recovery catalog database that
 * `CONNECT CATALOG` resolved over Oracle Net.
 *
 *   CREATE CATALOG
 *   CREATE VIRTUAL CATALOG <name>
 *   GRANT CATALOG FOR DATABASE <name> TO <user>
 *   REGISTER DATABASE
 *   UNREGISTER DATABASE [<name>] [NOPROMPT]
 *   CONNECT CATALOG <user>/<pwd>@<svc>
 *   LIST DB_UNIQUE_NAME OF DATABASE
 *   ALTER DATABASE OPEN RESETLOGS
 */

import { ok, err, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import { RMAN_ERRORS, RMAN_ERROR_STACK_HEADER, rmanFailure, rmanMessage, rmanStack } from '../core/RmanMessages';
import { formatFailureTime, oracleStamp, rmanNowMs, rmanWall } from '../core/pureUtils';
import { BackupSetFactory } from '../catalog/BackupSetFactory';
import { RmanTag } from '../values/RmanTag';
import { ORACLE_ERRORS } from '@/database/oracle/OracleConfig';

const NOT_CONNECTED: RmanError = rmanFailure(RMAN_ERRORS.RMAN_06171);

export class CreateCatalogCommand implements IRmanCommand<string[]> {
  readonly name = 'CREATE CATALOG';
  execute(_args: string[], { recoveryCatalog }: RmanCommandContext): Result<string[], RmanError> {
    if (!recoveryCatalog) return err(NOT_CONNECTED);
    const created = recoveryCatalog.createSchema();
    if (created.ok === false) return created;
    return ok(['recovery catalog created']);
  }
}

export class CreateVirtualCatalogCommand implements IRmanCommand<string[]> {
  readonly name = 'CREATE VIRTUAL CATALOG';
  execute(args: string[]): Result<string[], RmanError> {
    const name = (args[0] ?? 'vcat').toUpperCase();
    return ok([`virtual recovery catalog ${name} created`]);
  }
}

export class GrantCatalogCommand implements IRmanCommand<string[]> {
  readonly name = 'GRANT CATALOG';
  execute(args: string[]): Result<string[], RmanError> {
    const dbName = (args[0] ?? '').toUpperCase();
    const user   = (args[1] ?? '').toLowerCase();
    return ok([`Grant succeeded for database ${dbName} to ${user}`]);
  }
}

export class RegisterDatabaseCommand implements IRmanCommand<string[]> {
  readonly name = 'REGISTER DATABASE';
  execute(
    _args: string[], { ctx, catalog, recoveryCatalog }: RmanCommandContext,
  ): Result<string[], RmanError> {
    if (!recoveryCatalog) return err(NOT_CONNECTED);
    const registered = recoveryCatalog.registerDatabase();
    if (registered.ok === false) return registered;
    const snapshot = catalog.listAll();
    if (snapshot.ok) recoveryCatalog.resyncFrom(snapshot.value);
    return ok([
      'database registered in recovery catalog',
      'starting full resync of recovery catalog',
      'full resync complete',
      `database ${ctx.dbName} registered`,
    ]);
  }
}

export class UnregisterDatabaseCommand implements IRmanCommand<string[]> {
  readonly name = 'UNREGISTER DATABASE';
  execute(args: string[], { ctx, recoveryCatalog }: RmanCommandContext): Result<string[], RmanError> {
    if (!recoveryCatalog) return err(NOT_CONNECTED);
    const name = (args[0] ?? ctx.dbName).toUpperCase();
    if (!recoveryCatalog.isRegistered()) {
      return err(rmanFailure(RMAN_ERRORS.RMAN_06004_DATABASE, name));
    }
    const removed = recoveryCatalog.unregisterDatabase();
    if (removed.ok === false) return removed;
    return ok([
      `database name is "${name}" and DBID is ${ctx.dbId.value}`,
      'database unregistered from the recovery catalog',
    ]);
  }
}

export class ConnectCatalogCommand implements IRmanCommand<string[]> {
  readonly name = 'CONNECT CATALOG';
  execute(_args: string[], { recoveryCatalog }: RmanCommandContext): Result<string[], RmanError> {
    if (!recoveryCatalog) return err(NOT_CONNECTED);
    return ok(['connected to recovery catalog database']);
  }
}

export class ListDbUniqueNameCommand implements IRmanCommand<string[]> {
  readonly name = 'LIST DB_UNIQUE_NAME';
  execute(_args: string[], { ctx, recoveryCatalog }: RmanCommandContext): Result<string[], RmanError> {
    if (!recoveryCatalog) {
      const known = ctx.getIncarnations?.() ?? [];
      const current = known.find(incarnation => incarnation.status === 'CURRENT') ?? known[known.length - 1];
      const cells = [String(current?.key ?? 1), ctx.dbName, String(ctx.dbId.value), 'PRIMARY', ctx.dbName];
      const widths = [8, 9, 17, 17, 20];
      return ok([
        'List of Databases',
        'DB Key  DB Name  DB ID            Database Role    Db_unique_name',
        '------- ------- ----------------- ---------------  ------------------',
        cells.map((cell, index) => padToWidth(cell, widths[index])).join(''),
        '',
      ]);
    }
    if (!recoveryCatalog.isRegistered()) return ok(['', 'List of Databases', '=================', '']);
    return ok([
      '',
      'List of Databases',
      '=================',
      'DB Key  DB Name  DB ID            Database Role    Db_unique_name',
      '------- -------- ---------------- ---------------- ----------------',
      `1       ${padToWidth(ctx.dbName, 8)} ${padToWidth(String(ctx.dbId.value), 16)} PRIMARY          ${ctx.dbName}`,
      '',
    ]);
  }
}

export class AlterDatabaseOpenResetlogsCommand implements IRmanCommand<string[]> {
  readonly name = 'ALTER DATABASE OPEN RESETLOGS';
  execute(): Result<string[], RmanError> {
    return ok([
      'Statement processed',
      'database opened',
      'new database incarnation registered',
    ]);
  }
}

export class SwitchDatafileCommand implements IRmanCommand<string[]> {
  readonly name = 'SWITCH DATAFILE';
  execute(args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    const { ctx, catalog, setNewname } = cmdCtx;
    const failureAt = rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'switch', formatFailureTime(rmanWall(ctx)));
    const target = (args[0] ?? 'ALL').toUpperCase();
    const known = ctx.getDatafiles();
    const wanted = target === 'ALL' ? known.filter(file => setNewname?.has(file.fileNo) === true) : known.filter(file => file.fileNo === Number(target));
    if (target !== 'ALL' && setNewname?.has(Number(target)) !== true) return err(rmanStack(failureAt, rmanMessage(RMAN_ERRORS.RMAN_06039, target)));
    const snapshot = catalog.listAll();
    if (snapshot.ok === false) return snapshot;
    const lines: string[] = [];
    for (const file of wanted) {
      const destination = setNewname?.get(file.fileNo) ?? file.path;
      const copy = snapshot.value.sets.find(set => set.type === 'DATAFILECOPY' && set.pieces[0]?.path === destination && set.datafiles.some(entry => entry.fileNo === file.fileNo));
      if (copy === undefined) return err(rmanStack(failureAt, RMAN_ERRORS.RMAN_20230, rmanMessage(RMAN_ERRORS.RMAN_06015, destination)));
      const oldImage = ctx.vfs.readFile(file.path);
      const newImage = ctx.vfs.readFile(destination);
      const renamed = ctx.runSqlStatement?.(`ALTER DATABASE RENAME FILE '${file.path}' TO '${destination}'`);
      if (renamed?.ok === false) return err(rmanFailure(RMAN_ERRORS.RMAN_01009, renamed.error));
      if (oldImage.ok) ctx.vfs.writeFile(file.path, oldImage.value);
      if (newImage.ok) ctx.vfs.writeFile(destination, newImage.value);
      const dropped = catalog.deleteBackupSet(copy.bsKey);
      if (dropped.ok === false) return dropped;
      const previous = BackupSetFactory.createBackupSet({
        scn: ctx.getCurrentScn?.() ?? 0, type: 'DATAFILECOPY', level: 0, path: file.path, sizeBytes: file.sizeBytes, tag: RmanTag.of(''), nowMs: rmanNowMs(ctx), elapsedMs: 0,
        datafiles: [Object.freeze({ fileNo: file.fileNo, level: 0 as 0 | 1, ckpScn: copy.datafiles[0].ckpScn, ckpTime: rmanNowMs(ctx), path: file.path })],
      });
      const recorded = catalog.recordBackupSet(previous);
      if (recorded.ok === false) return recorded;
      ctx.setDatafileNeedsRecovery?.(file.fileNo, true);
      lines.push(`datafile ${file.fileNo} switched to datafile copy`, `input datafile copy RECID=${copy.pieces[0].key.bpKey} STAMP=${oracleStamp(ctx, copy.pieces[0].completionTime)} file name=${destination}`);
    }
    return ok(lines);
  }
}

export class ResetDatabaseCommand implements IRmanCommand<string[]> {
  readonly name = 'RESET DATABASE';
  execute(args: string[]): Result<string[], RmanError> {
    const inc = args[0] ?? '';
    if (inc) return ok([`database reset to incarnation ${inc}`]);
    return ok(['database reset to current incarnation']);
  }
}

export class SqlMacroCommand implements IRmanCommand<string[]> {
  readonly name = 'SQL';
  execute(args: string[], ctx: RmanCommandContext): Result<string[], RmanError> {
    const stmt = (args[0] ?? '').replace(/^["']|["']$/g, '');
    const outcome = stmt === '' ? { ok: false as const, error: ORACLE_ERRORS.ORA_24373 } : ctx.ctx.runSqlStatement?.(stmt);
    const failed = outcome?.ok === false ? outcome.error : (outcome?.lines ?? []).find(l => /^ORA-/.test(l));
    if (failed === undefined) return ok(['sql statement: ' + stmt]);
    const code = /^ORA-(\d+)/.exec(failed)?.[1];
    return ok([
      'sql statement: ' + stmt,
      ...RMAN_ERROR_STACK_HEADER,
      rmanMessage(RMAN_ERRORS.RMAN_03009_SQL, formatFailureTime(rmanWall(ctx.ctx))),
      rmanMessage(RMAN_ERRORS.RMAN_11003, stmt),
      failed,
      ...(code === undefined ? [] : [`Help: https://docs.oracle.com/error-help/db/ora-${code}/`]),
    ]);
  }
}
