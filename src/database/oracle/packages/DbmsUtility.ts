import { ORACLE_ERRORS } from '../OracleConfig';
import { nullableArgument } from './packageArguments';
import { packageFailure, withinPackage } from './packageFailure';
import { builtinPackageRegistry, type IPackageRoutine, type PackageCallContext } from './PackageRegistry';

const PACKAGE = 'DBMS_UTILITY';

class CompileSchema implements IPackageRoutine {
  readonly fullName = `${PACKAGE}.COMPILE_SCHEMA`;
  readonly parameters = ['schema', 'compile_all', 'reuse_settings'];

  invoke([written]: string[], { session, services }: PackageCallContext): string | null {
    const schema = nullableArgument(written);
    if (schema === 'SYS') throw packageFailure(ORACLE_ERRORS.ORA_20001_SYS_OBJECTS, withinPackage(PACKAGE, 387));
    if (schema === null || schema !== schema.toUpperCase() || services.catalog?.userExists(schema) !== true) throw packageFailure(ORACLE_ERRORS.ORA_20002_INVALID_SCHEMA, withinPackage(PACKAGE, 400));
    if (schema !== session.currentUser && !services.catalog.getSecurityEngine()?.privileges.hasSystemPrivilege(session.currentUser, 'ALTER ANY PROCEDURE')) {
      throw packageFailure(ORACLE_ERRORS.ORA_20000_NO_TEXT, withinPackage(PACKAGE, 427), withinPackage(PACKAGE, 427), ORACLE_ERRORS.ORA_24237, withinPackage(PACKAGE, 1456), withinPackage(PACKAGE, 422));
    }
    services.recompileSchema?.(schema);
    return null;
  }
}

export class DbmsUtility {
  static register(): void {
    builtinPackageRegistry.register(new CompileSchema());
  }
}
