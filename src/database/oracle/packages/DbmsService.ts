import { builtinPackageRegistry, type IPackageRoutine, type PackageCallContext } from './PackageRegistry';
import { packageFailure, withinPackage } from './packageFailure';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import { SERVICE_NAME_MAX_LENGTH, type DatabaseServiceRegistry, type ServiceRefusal } from '../services/DatabaseServiceRegistry';
import type { OracleError } from '../../engine/types/DatabaseError';

type ServiceCall = 'CREATE' | 'START' | 'STOP' | 'DELETE';

const DBMS_SERVICE_LINE: Record<ServiceCall, number> = { CREATE: 316, START: 486, STOP: 519, DELETE: 453 };

const RAISED_BY_SYS_ERROR = withinPackage('DBMS_SYS_ERROR', 86);
const withinServiceErrors = (line: number): string => withinPackage('DBMS_SERVICE_ERR', line);

function refusalFailure(refusal: ServiceRefusal, call: ServiceCall, name: string): OracleError {
  const entry = withinPackage('DBMS_SERVICE', DBMS_SERVICE_LINE[call]);
  switch (refusal) {
    case 'null-name': return packageFailure(ORACLE_ERRORS.ORA_44301, withinServiceErrors(17), entry);
    case 'null-network-name': return packageFailure(ORACLE_ERRORS.ORA_44302, withinServiceErrors(19), entry);
    case 'name-exists': return packageFailure(ORACLE_ERRORS.ORA_44303, withinServiceErrors(21), entry);
    case 'network-name-exists': return packageFailure(ORACLE_ERRORS.ORA_44314, withinServiceErrors(47), entry);
    case 'name-too-long':
      return packageFailure(oracleError(ORACLE_ERRORS.ORA_44306, SERVICE_NAME_MAX_LENGTH), RAISED_BY_SYS_ERROR, withinServiceErrors(28), entry);
    case 'unknown': return packageFailure(oracleError(ORACLE_ERRORS.ORA_44304, name), RAISED_BY_SYS_ERROR, withinServiceErrors(23), entry);
    case 'not-running': return packageFailure(oracleError(ORACLE_ERRORS.ORA_44311, name), RAISED_BY_SYS_ERROR, withinServiceErrors(40), entry);
    case 'internal': return packageFailure(ORACLE_ERRORS.ORA_44793, withinServiceErrors(95), entry);
    case 'running':
      return call === 'DELETE'
        ? packageFailure(oracleError(ORACLE_ERRORS.ORA_44305, name), withinPackage('DBMS_SERVICE', 68), withinPackage('DBMS_SERVICE', 458))
        : packageFailure(oracleError(ORACLE_ERRORS.ORA_44305, name), RAISED_BY_SYS_ERROR, withinServiceErrors(26), entry);
  }
}

abstract class ServiceRoutine implements IPackageRoutine {
  abstract readonly fullName: string;
  abstract readonly parameters: readonly string[];
  protected abstract readonly call: ServiceCall;

  invoke(args: string[], ctx: PackageCallContext): string | null {
    const services = ctx.services.databaseServices;
    if (!services) return null;
    const name = args[0] ?? '';
    const refusal = this.apply(services, name, args, ctx);
    if (refusal) throw refusalFailure(refusal, this.call, name);
    return null;
  }

  protected abstract apply(services: DatabaseServiceRegistry, name: string, args: string[], ctx: PackageCallContext): ServiceRefusal | null;
}

class CreateService extends ServiceRoutine {
  readonly fullName = 'DBMS_SERVICE.CREATE_SERVICE';
  readonly parameters = ['SERVICE_NAME', 'NETWORK_NAME'];
  protected readonly call = 'CREATE';
  protected apply(services: DatabaseServiceRegistry, name: string, args: string[], ctx: PackageCallContext): ServiceRefusal | null {
    return services.create(name, args[1] ?? '', ctx.session.containerId, ctx.session.containerName);
  }
}

class StartService extends ServiceRoutine {
  readonly fullName = 'DBMS_SERVICE.START_SERVICE';
  readonly parameters = ['SERVICE_NAME', 'INSTANCE_NAME'];
  protected readonly call = 'START';
  protected apply(services: DatabaseServiceRegistry, name: string, _args: string[], ctx: PackageCallContext): ServiceRefusal | null {
    return services.startByName(name, ctx.session.containerId);
  }
}

class StopService extends ServiceRoutine {
  readonly fullName = 'DBMS_SERVICE.STOP_SERVICE';
  readonly parameters = ['SERVICE_NAME', 'INSTANCE_NAME'];
  protected readonly call = 'STOP';
  protected apply(services: DatabaseServiceRegistry, name: string, _args: string[], ctx: PackageCallContext): ServiceRefusal | null {
    return services.stopByName(name, ctx.session.containerId);
  }
}

class DeleteService extends ServiceRoutine {
  readonly fullName = 'DBMS_SERVICE.DELETE_SERVICE';
  readonly parameters = ['SERVICE_NAME'];
  protected readonly call = 'DELETE';
  protected apply(services: DatabaseServiceRegistry, name: string, _args: string[], ctx: PackageCallContext): ServiceRefusal | null {
    return services.deleteByName(name, ctx.session.containerId);
  }
}

export class DbmsService {
  static register(): void {
    builtinPackageRegistry.register(new CreateService());
    builtinPackageRegistry.register(new StartService());
    builtinPackageRegistry.register(new StopService());
    builtinPackageRegistry.register(new DeleteService());
  }
}
