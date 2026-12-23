import { databaseRoleOf, dbUniqueNameOf } from '../core/databaseRole';
import { ok, err, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { padToWidth, renderTable, type TableColumn } from '@/network/devices/shells/cli/TextTable';
import {
  RMAN_ERRORS, RMAN_UNREGISTER_CONFIRMATION_PROMPT, rmanFailure, rmanMessage, rmanStack, rmanStackAfter,
} from '../core/RmanMessages';
import { formatFailureTime, rmanWall } from '../core/pureUtils';
import { CATALOG_VERSION, type CatalogConfirmation, type RecoveryCatalog } from '../catalog/recovery/RecoveryCatalog';
import type { CatalogRow } from '../catalog/recovery/records';

const NOT_CONNECTED: RmanError = rmanFailure(RMAN_ERRORS.RMAN_06171);
export const FULL_RESYNC_LINES: readonly string[] = ['starting full resync of recovery catalog', 'full resync complete'];

export function failureOfCommand(verb: string, cmdCtx: Pick<RmanCommandContext, 'ctx'>): string {
  return rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, verb, formatFailureTime(rmanWall(cmdCtx.ctx)));
}

export function failedOnDefaultChannel(verb: string, cmdCtx: Pick<RmanCommandContext, 'ctx'>): string {
  return rmanMessage(RMAN_ERRORS.RMAN_03009_COMMAND, verb, formatFailureTime(rmanWall(cmdCtx.ctx)));
}

export function errorLines(error: RmanError): string[] {
  return error.code === 'ERROR_STACK' ? error.message.split('\n') : [`${error.code.replace('_', '-')}: ${error.message}`];
}

function under(line: string, error: RmanError): RmanError {
  return rmanStackAfter((error as { preamble?: readonly string[] }).preamble ?? [], line, ...errorLines(error));
}

export class CreateCatalogCommand implements IRmanCommand<string[]> {
  readonly name = 'CREATE CATALOG';
  execute(args: string[], { recoveryCatalog }: RmanCommandContext): Result<string[], RmanError> {
    if (!recoveryCatalog) return err(NOT_CONNECTED);
    const created = recoveryCatalog.createSchema(args[0]);
    return created.ok === false ? created : ok(['recovery catalog created']);
  }
}

export class ConfirmedCatalogCommand implements IRmanCommand<string[]> {
  readonly name: string;
  constructor(private readonly action: CatalogConfirmation) { this.name = `${action} CATALOG`; }

  execute(_args: string[], { recoveryCatalog }: RmanCommandContext): Result<string[], RmanError> {
    if (!recoveryCatalog) return err(NOT_CONNECTED);
    if (!recoveryCatalog.confirms(this.action)) {
      return ok([`recovery catalog owner is ${recoveryCatalog.owner}`, `enter ${this.name} command again to confirm catalog ${this.action === 'DROP' ? 'removal' : 'upgrade'}`]);
    }
    if (!recoveryCatalog.installed()) return err(rmanFailure(RMAN_ERRORS.RMAN_06428));
    if (this.action === 'UPGRADE') {
      const release = CATALOG_VERSION.slice(0, -3);
      return ok([`recovery catalog upgraded to version ${CATALOG_VERSION}`, `DBMS_RCVMAN package upgraded to version ${release}`, `DBMS_RCVCAT package upgraded to version ${release}.`]);
    }
    const dropped = recoveryCatalog.dropSchema();
    return dropped.ok === false ? dropped : ok(['recovery catalog dropped']);
  }
}

export class CatalogPrivilegeCommand implements IRmanCommand<string[]> {
  constructor(readonly name: 'GRANT' | 'REVOKE' | 'CREATE VIRTUAL CATALOG') {}
  execute(args: string[], { recoveryCatalog }: RmanCommandContext): Result<string[], RmanError> {
    if (!recoveryCatalog) return err(NOT_CONNECTED);
    if (!recoveryCatalog.installed()) return err(rmanFailure(RMAN_ERRORS.RMAN_06428));
    const user = args[0]?.replace(/"/g, '').toUpperCase();
    if (user !== undefined && !recoveryCatalog.knowsUser(user)) return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_06004_CATALOG_ERROR, RMAN_ERRORS.RMAN_20022)));
    return err(rmanFailure(RMAN_ERRORS.RMAN_07543));
  }
}

export class RegisterDatabaseCommand implements IRmanCommand<string[]> {
  readonly name = 'REGISTER DATABASE';
  execute(_args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    const { recoveryCatalog } = cmdCtx;
    if (!recoveryCatalog) return err(NOT_CONNECTED);
    const registered = recoveryCatalog.registerDatabase();
    if (registered.ok === false) {
      const twice = errorLines(registered.error)[0] === RMAN_ERRORS.RMAN_20002;
      return err(under((twice ? failedOnDefaultChannel : failureOfCommand)('register', cmdCtx), registered.error));
    }
    return ok(['database registered in recovery catalog', ...FULL_RESYNC_LINES]);
  }
}

export class ResyncCatalogCommand implements IRmanCommand<string[]> {
  readonly name = 'RESYNC CATALOG';
  execute(_args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    const { recoveryCatalog } = cmdCtx;
    if (!recoveryCatalog) return err(NOT_CONNECTED);
    const synchronized = recoveryCatalog.resync(true);
    return synchronized.ok === false ? err(under(failureOfCommand('resync', cmdCtx), synchronized.error)) : ok([...FULL_RESYNC_LINES]);
  }
}

export function databaseIdentity(name: string, dbId: number | string): string {
  return `database name is "${name}" and DBID is ${dbId}`;
}

const UNREGISTERED = 'database unregistered from the recovery catalog';

function databaseToUnregister(name: string | undefined, cmdCtx: RmanCommandContext, catalog: RecoveryCatalog): Result<{ readonly dbKey: number; readonly name: string; readonly dbId: number }, RmanError> {
  const { ctx, targetConnected, setDbid } = cmdCtx;
  if (name === undefined && targetConnected === false && setDbid?.value === undefined) return err(rmanFailure(RMAN_ERRORS.RMAN_06740));
  if (name === undefined) {
    const located = catalog.locate();
    return located.ok === false ? located : ok({ dbKey: located.value.dbKey, name: catalog.databaseWithId(located.value.dbId)?.name ?? ctx.dbName, dbId: located.value.dbId });
  }
  const matches = catalog.databaseNamed(name.replace(/["']/g, '')).filter(row => setDbid?.value === undefined || row.DBID === setDbid.value);
  if (matches.length === 1) return ok({ dbKey: Number(matches[0].DB_KEY), name: String(matches[0].NAME), dbId: Number(matches[0].DBID) });
  return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_06004_CATALOG_ERROR, matches.length === 0 ? RMAN_ERRORS.RMAN_20001 : RMAN_ERRORS.RMAN_20005)));
}

export class UnregisterDatabaseCommand implements IRmanCommand<string[]> {
  readonly name = 'UNREGISTER DATABASE';
  execute(args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    const { recoveryCatalog, ctx, ask } = cmdCtx;
    if (!recoveryCatalog) return err(NOT_CONNECTED);
    if (!recoveryCatalog.installed()) return err(rmanFailure(RMAN_ERRORS.RMAN_06428));
    const words = (args[0] ?? '').trim();
    const noPrompt = /(?:^|\s)NOPROMPT$/i.test(words);
    const name = words.replace(/(?:^|\s)NOPROMPT$/i, '').trim();
    const database = databaseToUnregister(name === '' ? undefined : name, cmdCtx, recoveryCatalog);
    const announced = databaseIdentity(database.ok ? database.value.name : name.toUpperCase() || ctx.dbName, database.ok ? database.value.dbId : cmdCtx.setDbid?.value ?? ctx.dbId.value);
    if (database.ok === false && errorLines(database.error)[0] === RMAN_ERRORS.RMAN_06740) return database;
    const remove = (): Result<string[], RmanError> => {
      if (database.ok === false) return database;
      const removed = recoveryCatalog.unregisterDatabase(database.value);
      return removed.ok === false ? removed : ok([UNREGISTERED]);
    };
    if (noPrompt || ask === undefined) {
      const removed = remove();
      return removed.ok === false ? err(rmanStackAfter([announced], ...errorLines(removed.error))) : ok([announced, ...removed.value]);
    }
    ask({ listing: [], prompt: RMAN_UNREGISTER_CONFIRMATION_PROMPT, proceed: remove });
    return ok([announced, '']);
  }
}

interface ListedDatabase {
  readonly key: string;
  readonly name: string;
  readonly id: string;
  readonly role: string;
  readonly uniqueName: string;
}

const DATABASE_LIST_WIDTHS = [8, 9, 17, 17, 20];

function databaseListLines(databases: readonly ListedDatabase[]): string[] {
  return [
    'List of Databases',
    'DB Key  DB Name  DB ID            Database Role    Db_unique_name',
    '------- ------- ----------------- ---------------  ------------------',
    ...databases.map(({ key, name, id, role, uniqueName }) => [key, name, id, role, uniqueName].map((cell, index) => padToWidth(cell, DATABASE_LIST_WIDTHS[index])).join('')),
    '',
  ];
}

export class ListDbUniqueNameCommand implements IRmanCommand<string[]> {
  readonly name = 'LIST DB_UNIQUE_NAME';
  execute(_args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    const { ctx, recoveryCatalog } = cmdCtx;
    if (!recoveryCatalog) {
      const known = ctx.getIncarnations?.() ?? [];
      const current = known.find(incarnation => incarnation.status === 'CURRENT') ?? known[known.length - 1];
      return ok(databaseListLines([{ key: String(current?.key ?? 1), name: ctx.dbName, id: String(ctx.dbId.value), role: databaseRoleOf(ctx), uniqueName: dbUniqueNameOf(ctx) }]));
    }
    if (!recoveryCatalog.installed()) return err(rmanStack(failureOfCommand('list', cmdCtx), RMAN_ERRORS.RMAN_06428));
    return ok(databaseListLines(recoveryCatalog.databases().map(row => ({
      key: String(row.DB_KEY), name: String(row.NAME), id: String(row.DBID), role: String(row.DATABASE_ROLE), uniqueName: String(row.DB_UNIQUE_NAME),
    }))));
  }
}

export function incarnationOfCatalogLines(rows: readonly CatalogRow[], dateOf: (value: string) => string): string[] {
  const columns: ReadonlyArray<TableColumn<CatalogRow>> = [
    { header: 'DB Key', width: 7, value: row => String(row.DB_KEY) },
    { header: 'Inc Key', width: 7, value: row => String(row.DBINC_KEY) },
    { header: 'DB Name', width: 8, value: row => String(row.NAME) },
    { header: 'DB ID', width: 16, value: row => String(row.DBID) },
    { header: 'STATUS', width: 7, value: row => String(row.STATUS) },
    { header: 'Reset SCN', width: 10, value: row => String(row['RESETLOGS_CHANGE#']) },
    { header: 'Reset Time', value: row => dateOf(String(row.RESETLOGS_TIME)) },
  ];
  return renderTable(rows, columns, { gap: 1, rule: false });
}
