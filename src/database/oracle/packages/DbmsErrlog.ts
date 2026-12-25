import { builtinPackageRegistry, type IPackageRoutine, type PackageCallContext } from './PackageRegistry';
import { OracleError } from '../../engine/types/DatabaseError';
import { packageFailure } from './packageFailure';
import { ORACLE_ERRORS, oracleError, oracleErrorCode } from '../OracleConfig';
import { defaultErrorLogTableName, errorLogColumns } from '../executor/ErrorLogging';

const WITHIN_DBMS_ERRLOG = (line: number): string => `ORA-06512: at "SYS.DBMS_ERRLOG", line ${line}`;

function failure(template: string, ...stack: string[]): OracleError {
  return packageFailure(oracleError(template), ...stack);
}

class CreateErrorLog implements IPackageRoutine {
  readonly fullName = 'DBMS_ERRLOG.CREATE_ERROR_LOG';
  readonly parameters = ['DML_TABLE_NAME', 'ERR_LOG_TABLE_NAME', 'ERR_LOG_TABLE_OWNER', 'ERR_LOG_TABLE_SPACE', 'SKIP_UNSUPPORTED'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const storage = ctx.services.storage;
    if (!storage) return null;
    const current = ctx.session.currentSchema;
    const dml = (args[0] ?? '').toUpperCase();
    const dmlDot = dml.indexOf('.');
    const dmlOwner = dmlDot > 0 ? dml.slice(0, dmlDot) : current;
    const dmlName = dmlDot > 0 ? dml.slice(dmlDot + 1) : dml;
    const meta = storage.getTableMeta(dmlOwner, dmlName);
    if (!meta) throw failure(ORACLE_ERRORS.ORA_00942, 'ORA-06512: at "SYS.DBMS_SQL", line 1134', WITHIN_DBMS_ERRLOG(225));
    const logName = (args[1] ?? '') === '' ? defaultErrorLogTableName(dmlName) : args[1].toUpperCase();
    const logOwner = (args[2] ?? '') === '' ? dmlOwner : args[2].toUpperCase();
    const skip = (args[4] ?? '').toUpperCase() === 'TRUE';
    const source = skip ? meta.columns.filter(column => /^(NUMBER|FLOAT|VARCHAR2|NVARCHAR2|CHAR|NCHAR|DATE|RAW|TIMESTAMP.*|ROWID|UROWID)$/i.test(column.dataType.name)) : meta.columns;
    const columns = (() => {
      try { return errorLogColumns(source); } catch (error) {
        if (error instanceof OracleError) throw new OracleError(20069, `${error.message.replace(/^ORA-\d+: /, '')}\n${WITHIN_DBMS_ERRLOG(442)}`);
        throw error;
      }
    })();
    if (storage.getTableMeta(logOwner, logName) || storage.viewExists(logOwner, logName)) {
      throw failure(ORACLE_ERRORS.ORA_00955, WITHIN_DBMS_ERRLOG(117), WITHIN_DBMS_ERRLOG(111), WITHIN_DBMS_ERRLOG(460));
    }
    ctx.services.commit?.();
    storage.ensureSchema(logOwner);
    storage.createTable({ schema: logOwner, name: logName, columns, constraints: [], tablespace: (args[3] ?? '') === '' ? ctx.services.catalog?.getUser(logOwner)?.defaultTablespace ?? 'USERS' : args[3].toUpperCase(), rowCount: 0 });
    return null;
  }
}

export class DbmsErrlog {
  static register(): void {
    builtinPackageRegistry.register(new CreateErrorLog());
  }
}
