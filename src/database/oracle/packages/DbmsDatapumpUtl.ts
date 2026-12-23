import { decodeBrokerCommand } from '../dataguard/BrokerCommandCodec';
import type { DataPumpRequest } from '../datapump/DataPumpJob';
import { builtinPackageRegistry, type IPackageRoutine, type PackageCallContext } from './PackageRegistry';

class RunClientJobRoutine implements IPackageRoutine {
  readonly fullName = 'DBMS_DATAPUMP_UTL.RUN_CLIENT_JOB';
  readonly returnType = 'VARCHAR2' as const;

  invoke(args: string[], ctx: PackageCallContext): string | null {
    const request = JSON.parse(decodeBrokerCommand(args[0] ?? '')) as DataPumpRequest;
    const outcome = ctx.services.runDataPumpJob?.(ctx.session.sessionUser, request);
    return outcome === undefined ? null : JSON.stringify(outcome);
  }
}

export class DbmsDatapumpUtl {
  static register(): void {
    builtinPackageRegistry.register(new RunClientJobRoutine());
  }
}
