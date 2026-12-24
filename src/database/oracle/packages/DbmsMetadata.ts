import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import { withTransformParameter } from '../metadata/DdlTransform';
import { builtinPackageRegistry, type IPackageRoutine, type PackageCallContext } from './PackageRegistry';
import { isNullArgument } from './packageArguments';
import { packageFailure, withinPackage } from './packageFailure';

class SetTransformParam implements IPackageRoutine {
  readonly fullName = 'DBMS_METADATA.SET_TRANSFORM_PARAM';
  readonly parameters = ['transform_handle', 'name', 'value', 'object_type'];

  invoke([, name, value]: string[], ctx: PackageCallContext): string | null {
    const enabled = isNullArgument(value) || !/^(?:FALSE|0)$/i.test(value.trim());
    const transform = withTransformParameter(ctx.session.ddlTransform, name ?? '', enabled);
    if (transform === null) {
      throw packageFailure(
        oracleError(ORACLE_ERRORS.ORA_31600, name ?? '', 'NAME', 'SET_TRANSFORM_PARAM'),
        withinPackage('DBMS_SYS_ERROR', 105), withinPackage('DBMS_METADATA_INT', 8892), withinPackage('DBMS_METADATA_INT', 10465), withinPackage('DBMS_METADATA', 8552),
      );
    }
    ctx.session.ddlTransform = transform;
    return null;
  }
}

export class DbmsMetadata {
  static register(): void {
    builtinPackageRegistry.register(new SetTransformParam());
  }
}
