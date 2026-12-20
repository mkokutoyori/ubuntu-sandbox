import { builtinPackageRegistry, type IPackageRoutine, type PackageCallContext } from './PackageRegistry';
import { packageFailure, withinPackage } from './packageFailure';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import {
  SERVICE_NAME_MAX_LENGTH,
  type ConnectionBalanceGoal, type DatabaseServiceRegistry, type FailoverMethod, type FailoverSettings,
  type FailoverType, type ServiceAttributes, type ServiceGoal, type ServiceRefusal,
} from '../services/DatabaseServiceRegistry';
import type { OracleError } from '../../engine/types/DatabaseError';
import {
  serviceDisconnectionTermination, serviceStopTermination, type ServiceDisconnection,
} from '../security/SessionTermination';

type ServiceCall = 'CREATE' | 'START' | 'STOP' | 'DELETE' | 'MODIFY';

const DBMS_SERVICE_LINE: Record<ServiceCall, number> = { CREATE: 316, START: 486, STOP: 519, DELETE: 453, MODIFY: 398 };
const MODIFY_GOAL_CHECK_LINE = 406;
const MODIFY_ALL_NULL_LINE = 414;
const FAILOVER_CHECK_CALLER_LINE: Partial<Record<ServiceCall, number>> = { CREATE: 329, MODIFY: 418 };
const FAILOVER_METHOD_CHECK_LINE = 533;
const FAILOVER_TYPE_CHECK_LINE = 540;
const DRAIN_TIMEOUT_CHECK_LINES = [85, 512] as const;
const STOP_OPTIONS: ReadonlySet<string> = new Set(['NONE', 'IMMEDIATE']);

const SERVICE_CONSTANTS: Readonly<Record<string, number>> = {
  GOAL_NONE: 0, GOAL_SERVICE_TIME: 1, GOAL_THROUGHPUT: 2,
  CLB_GOAL_SHORT: 1, CLB_GOAL_LONG: 2,
  POST_TRANSACTION: 0, IMMEDIATE: 1, NOREPLAY: 2,
};

const GOALS: Readonly<Record<number, ServiceGoal>> = { 0: 'NONE', 1: 'SERVICE_TIME', 2: 'THROUGHPUT' };
const CLB_GOALS: Readonly<Record<number, ConnectionBalanceGoal>> = { 1: 'SHORT', 2: 'LONG' };
const FAILOVER_METHODS: ReadonlySet<string> = new Set<FailoverMethod>(['NONE', 'BASIC']);
const FAILOVER_TYPES: ReadonlySet<string> = new Set<FailoverType>(['NONE', 'SESSION', 'SELECT']);
const DISCONNECTIONS: Readonly<Record<number, ServiceDisconnection>> = { 1: 'IMMEDIATE', 2: 'NOREPLAY' };

const RAISED_BY_SYS_ERROR = withinPackage('DBMS_SYS_ERROR', 86);
const withinServiceErrors = (line: number): string => withinPackage('DBMS_SERVICE_ERR', line);

class InvalidServiceArgument extends Error {
  constructor(readonly frames: string) { super(frames); }
}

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

function absent(text: string | undefined): boolean {
  return text === undefined || text === '' || text.toUpperCase() === 'NULL';
}

function numberArgument(text: string | undefined): number | null {
  if (absent(text)) return null;
  const bare = text!.trim().replace(/^DBMS_SERVICE\./i, '').toUpperCase();
  if (SERVICE_CONSTANTS[bare] !== undefined) return SERVICE_CONSTANTS[bare];
  const value = Number(bare);
  return Number.isFinite(value) ? value : null;
}

function booleanArgument(text: string | undefined): boolean | null {
  if (absent(text)) return null;
  return text!.trim().toUpperCase() === 'TRUE';
}

function invalidAtEntry(line: number): InvalidServiceArgument {
  return new InvalidServiceArgument([withinServiceErrors(51), withinPackage('DBMS_SERVICE', line)].join('\n'));
}

function enumerated<T>(text: string | undefined, table: Readonly<Record<number, T>>, line: number): T | null {
  const value = numberArgument(text);
  if (value === null) return null;
  const chosen = table[value];
  if (chosen === undefined) throw invalidAtEntry(line);
  return chosen;
}

function failoverWord(text: string | undefined, allowed: ReadonlySet<string>, checkLine: number, call: ServiceCall): string | null {
  if (absent(text)) return null;
  if (!allowed.has(text!)) {
    throw new InvalidServiceArgument([
      withinPackage('DBMS_SYS_ERROR', 79), withinPackage('DBMS_SERVICE', checkLine),
      withinPackage('DBMS_SERVICE', FAILOVER_CHECK_CALLER_LINE[call]!),
    ].join('\n'));
  }
  return text!;
}

function failoverOf(args: { method?: string; type?: string; retries?: string; delay?: string }, call: ServiceCall): FailoverSettings {
  return {
    method: failoverWord(args.method, FAILOVER_METHODS, FAILOVER_METHOD_CHECK_LINE, call) as FailoverMethod | null,
    type: failoverWord(args.type, FAILOVER_TYPES, FAILOVER_TYPE_CHECK_LINE, call) as FailoverType | null,
    retries: numberArgument(args.retries),
    delay: numberArgument(args.delay),
  };
}

function invalidArgument(failure: InvalidServiceArgument): OracleError {
  return packageFailure(ORACLE_ERRORS.ORA_44316, failure.frames);
}

abstract class ServiceRoutine implements IPackageRoutine {
  abstract readonly fullName: string;
  abstract readonly parameters: readonly string[];
  protected abstract readonly call: ServiceCall;

  invoke(args: string[], ctx: PackageCallContext): string | null {
    const services = ctx.services.databaseServices;
    if (!services) return null;
    const name = args[0] ?? '';
    let refusal: ServiceRefusal | null;
    try {
      refusal = this.apply(services, name, args, ctx);
    } catch (failure) {
      if (failure instanceof InvalidServiceArgument) throw invalidArgument(failure);
      throw failure;
    }
    if (refusal) throw refusalFailure(refusal, this.call, name);
    return null;
  }

  protected abstract apply(services: DatabaseServiceRegistry, name: string, args: string[], ctx: PackageCallContext): ServiceRefusal | null;
}

class CreateService extends ServiceRoutine {
  readonly fullName = 'DBMS_SERVICE.CREATE_SERVICE';
  readonly parameters = [
    'SERVICE_NAME', 'NETWORK_NAME', 'GOAL', 'DTP', 'AQ_HA_NOTIFICATIONS', 'FAILOVER_METHOD',
    'FAILOVER_TYPE', 'FAILOVER_RETRIES', 'FAILOVER_DELAY', 'CLB_GOAL', 'EDITION',
  ];
  protected readonly call = 'CREATE';
  protected apply(services: DatabaseServiceRegistry, name: string, args: string[], ctx: PackageCallContext): ServiceRefusal | null {
    const entryLine = DBMS_SERVICE_LINE.CREATE;
    const goal = enumerated(args[2], GOALS, entryLine);
    const clbGoal = enumerated(args[9], CLB_GOALS, entryLine);
    const failover = failoverOf({ method: args[5], type: args[6], retries: args[7], delay: args[8] }, 'CREATE');
    const attributes: Partial<ServiceAttributes> = {
      ...(goal !== null ? { goal } : {}),
      ...(clbGoal !== null ? { clbGoal } : {}),
      dtp: booleanArgument(args[3]) ?? false,
      aqHaNotifications: booleanArgument(args[4]) ?? false,
      failover,
      edition: absent(args[10]) ? null : args[10].toUpperCase(),
    };
    return services.create(name, args[1] ?? '', ctx.session.containerId, ctx.session.containerName, attributes);
  }
}

class ModifyService extends ServiceRoutine {
  readonly fullName = 'DBMS_SERVICE.MODIFY_SERVICE';
  readonly parameters = [
    'SERVICE_NAME', 'GOAL', 'DTP', 'AQ_HA_NOTIFICATIONS', 'FAILOVER_METHOD', 'FAILOVER_TYPE',
    'FAILOVER_RETRIES', 'FAILOVER_DELAY', 'CLB_GOAL', 'EDITION', 'MODIFY_EDITION',
  ];
  protected readonly call = 'MODIFY';
  protected apply(services: DatabaseServiceRegistry, name: string, args: string[], ctx: PackageCallContext): ServiceRefusal | null {
    if (!services.find(name, ctx.session.containerId)) return 'unknown';
    const goal = enumerated(args[1], GOALS, MODIFY_GOAL_CHECK_LINE);
    const clbGoal = enumerated(args[8], CLB_GOALS, MODIFY_GOAL_CHECK_LINE);
    const dtp = booleanArgument(args[2]);
    const aqHaNotifications = booleanArgument(args[3]);
    const modifyEdition = booleanArgument(args[10]) === true;
    const given = [args[1], args[2], args[3], args[4], args[5], args[6], args[7], args[8]].some(arg => !absent(arg));
    if (!given && !modifyEdition) {
      throw packageFailure(ORACLE_ERRORS.ORA_44315, withinServiceErrors(49), withinPackage('DBMS_SERVICE', MODIFY_ALL_NULL_LINE));
    }
    const failover = failoverOf({ method: args[4], type: args[5], retries: args[6], delay: args[7] }, 'MODIFY');
    return services.modifyByName(name, ctx.session.containerId, {
      ...(goal !== null ? { goal } : {}),
      ...(clbGoal !== null ? { clbGoal } : {}),
      ...(dtp !== null ? { dtp } : {}),
      ...(aqHaNotifications !== null ? { aqHaNotifications } : {}),
      failover,
      ...(modifyEdition ? { edition: absent(args[9]) ? null : args[9].toUpperCase() } : {}),
    });
  }
}

class StartService extends ServiceRoutine {
  readonly fullName = 'DBMS_SERVICE.START_SERVICE';
  readonly parameters = ['SERVICE_NAME', 'INSTANCE_NAME'];
  protected readonly call = 'START';
  protected apply(services: DatabaseServiceRegistry, name: string, _args: string[], ctx: PackageCallContext): ServiceRefusal | null {
    const service = services.find(name, ctx.session.containerId);
    const wasRunning = service !== undefined && services.isRunning(service);
    const refusal = services.startByName(name, ctx.session.containerId);
    if (refusal === null && service && !wasRunning && services.isRunning(service)) {
      ctx.services.alertLog?.(`Started service ${service.name}/${service.networkName}/${service.networkName}`);
    }
    return refusal;
  }
}

class StopService extends ServiceRoutine {
  readonly fullName = 'DBMS_SERVICE.STOP_SERVICE';
  readonly parameters = ['SERVICE_NAME', 'INSTANCE_NAME', 'STOP_OPTION', 'DRAIN_TIMEOUT', 'REPLAY'];
  protected readonly call = 'STOP';
  protected apply(services: DatabaseServiceRegistry, name: string, args: string[], ctx: PackageCallContext): ServiceRefusal | null {
    const drainTimeout = numberArgument(args[3]) ?? 0;
    if (drainTimeout < 0) {
      throw packageFailure(ORACLE_ERRORS.ORA_01426, ...DRAIN_TIMEOUT_CHECK_LINES.map(line => withinPackage('DBMS_SERVICE', line)));
    }
    const stopOption = absent(args[2]) ? 'NONE' : args[2].trim().toUpperCase();
    if (!STOP_OPTIONS.has(stopOption)) throw invalidAtEntry(DBMS_SERVICE_LINE.STOP);
    const replay = booleanArgument(args[4]) ?? true;
    const service = services.find(name, ctx.session.containerId);
    const wasRunning = service !== undefined && services.isRunning(service);
    const refusal = services.stopByName(name, ctx.session.containerId);
    if (refusal !== null || !service || !wasRunning || services.isRunning(service)) return refusal;
    ctx.services.alertLog?.(`Stopped service ${service.name}`);
    if (stopOption !== 'IMMEDIATE') return null;
    const termination = serviceStopTermination(replay);
    if (drainTimeout > 0) ctx.services.drainServiceSessions?.(service.name, termination, drainTimeout);
    else ctx.services.terminateServiceSessions?.(service.name, termination, ctx.session.sid);
    return null;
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

class DisconnectSession implements IPackageRoutine {
  readonly fullName = 'DBMS_SERVICE.DISCONNECT_SESSION';
  readonly parameters = ['SERVICE_NAME', 'DISCONNECT_OPTION', 'GUID'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const services = ctx.services.databaseServices;
    const service = services?.find(args[0] ?? '', ctx.session.containerId);
    if (!services || !service || !services.isRunning(service)) return null;
    const option = numberArgument(args[1]);
    const disconnection = (option !== null ? DISCONNECTIONS[option] : undefined) ?? 'POST_TRANSACTION';
    ctx.services.terminateServiceSessions?.(service.name, serviceDisconnectionTermination(disconnection), ctx.session.sid);
    return null;
  }
}

export class DbmsService {
  static register(): void {
    builtinPackageRegistry.register(new CreateService());
    builtinPackageRegistry.register(new ModifyService());
    builtinPackageRegistry.register(new StartService());
    builtinPackageRegistry.register(new StopService());
    builtinPackageRegistry.register(new DeleteService());
    builtinPackageRegistry.register(new DisconnectSession());
  }
}

