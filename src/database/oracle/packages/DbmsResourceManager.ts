import { builtinPackageRegistry, type IPackageRoutine, type PackageCallContext } from './PackageRegistry';
import { MAPPING_ATTRIBUTES, ResourceManagerRefusal, type ResourceManager, type ResourceManagerCheck } from '../resource/ResourceManager';
import { packageFailure, withinPackage } from './packageFailure';
import { nullableArgument } from './packageArguments';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';

const PACKAGE = 'DBMS_RESOURCE_MANAGER';
const INTERNALS = 'DBMS_RMIN_SYS';
const SYS_ERROR = 'DBMS_SYS_ERROR';

type Frame = number | readonly [string, number];
type RoutineStacks = Partial<Record<ResourceManagerCheck, readonly Frame[]>>;

const sysError = (line: number): Frame => [SYS_ERROR, line];

function stackOf(frames: readonly Frame[], packageLine: number): string[] {
  return [
    ...frames.map(frame => typeof frame === 'number' ? withinPackage(INTERNALS, frame) : withinPackage(frame[0], frame[1])),
    withinPackage(PACKAGE, packageLine),
  ];
}

function runOrFail(packageLine: number, stacks: RoutineStacks, run: () => void): null {
  try {
    run();
    return null;
  } catch (failure) {
    if (!(failure instanceof ResourceManagerRefusal)) throw failure;
    const [message, ...detail] = failure.lines;
    throw packageFailure(message, ...detail, ...stackOf(stacks[failure.check] ?? [], packageLine));
  }
}

function argumentFailure(template: string, value: string, frames: readonly Frame[], packageLine: number): never {
  throw packageFailure(oracleError(template, value), ...stackOf(frames, packageLine));
}

function manager(ctx: PackageCallContext): ResourceManager | null {
  return ctx.services.resourceManager ?? null;
}

function text(value: string | undefined): string | null {
  return nullableArgument(value);
}

function constantOrText(value: string | undefined): string | null {
  const given = nullableArgument(value);
  const constant = given === null ? null : /^DBMS_RESOURCE_MANAGER\.([A-Z_]+)$/i.exec(given.trim());
  return constant !== null && MAPPING_ATTRIBUTES.some(attribute => attribute === constant[1].toUpperCase())
    ? constant[1].toUpperCase()
    : given;
}

function numberOrNull(value: string | undefined): number | null {
  const given = nullableArgument(value);
  return given === null ? null : Number(given);
}

function booleanOf(value: string | undefined): boolean | null {
  const given = nullableArgument(value);
  return given === null ? null : given.trim().toUpperCase() === 'TRUE';
}

class CreatePendingArea implements IPackageRoutine {
  readonly fullName = `${PACKAGE}.CREATE_PENDING_AREA`;
  readonly parameters = [];
  invoke(_args: string[], ctx: PackageCallContext): string | null {
    manager(ctx)?.createPendingArea();
    return null;
  }
}

class ClearPendingArea implements IPackageRoutine {
  readonly fullName = `${PACKAGE}.CLEAR_PENDING_AREA`;
  readonly parameters = [];
  invoke(_args: string[], ctx: PackageCallContext): string | null {
    manager(ctx)?.clearPendingArea();
    return null;
  }
}

class ValidatePendingArea implements IPackageRoutine {
  readonly fullName = `${PACKAGE}.VALIDATE_PENDING_AREA`;
  readonly parameters = [];
  invoke(_args: string[], ctx: PackageCallContext): string | null {
    const rm = manager(ctx);
    if (!rm) return null;
    return runOrFail(669, {
      pending: [3699, 3809], validation: [3699, 3809], 'other-groups': [3743, sysError(95), 3733, 3794, 3806],
    }, () => rm.validatePendingArea());
  }
}

class SubmitPendingArea implements IPackageRoutine {
  readonly fullName = `${PACKAGE}.SUBMIT_PENDING_AREA`;
  readonly parameters = [];
  invoke(_args: string[], ctx: PackageCallContext): string | null {
    const rm = manager(ctx);
    if (!rm) return null;
    return runOrFail(679, {
      pending: [3699, 3809, 4451], validation: [3699, 3809, 4451], 'other-groups': [3743, sysError(95), 3733, 3794, 3806, 4451],
    }, () => rm.submitPendingArea());
  }
}

class CreateConsumerGroup implements IPackageRoutine {
  readonly fullName = `${PACKAGE}.CREATE_CONSUMER_GROUP`;
  readonly parameters = ['CONSUMER_GROUP', 'COMMENT', 'CPU_MTH', 'MGMT_MTH', 'CATEGORY'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const rm = manager(ctx);
    if (!rm) return null;
    const [group, comment, cpuMethod, managementMethod, category] = args;
    return runOrFail(175, {
      pending: [1503, 834, 1453], exists: [1503, sysError(86), 393, 1477], method: [1503, sysError(95), 1483],
      category: [1503, sysError(86), 543, 1487],
    }, () => rm.createConsumerGroup(
      text(group) ?? '', text(comment) ?? '', text(managementMethod) ?? text(cpuMethod) ?? 'ROUND-ROBIN', text(category) ?? 'OTHER',
    ));
  }
}

class DeleteConsumerGroup implements IPackageRoutine {
  readonly fullName = `${PACKAGE}.DELETE_CONSUMER_GROUP`;
  readonly parameters = ['CONSUMER_GROUP'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const rm = manager(ctx);
    if (!rm) return null;
    return runOrFail(226, {
      pending: [1633, 834, 1610], 'missing-group': [1633, sysError(86), 390, 1616], mandatory: [1633, sysError(86), 408, 1619],
      referenced: [1633, sysError(86), 422, 1623],
    }, () => rm.deleteConsumerGroup(text(args[0]) ?? ''));
  }
}

class CreatePlan implements IPackageRoutine {
  readonly fullName = `${PACKAGE}.CREATE_PLAN`;
  readonly parameters = [
    'PLAN', 'COMMENT', 'CPU_MTH', 'ACTIVE_SESS_POOL_MTH', 'PARALLEL_DEGREE_LIMIT_MTH', 'QUEUEING_MTH', 'MGMT_MTH', 'SUB_PLAN',
    'MAX_IOPS', 'MAX_MBPS',
  ];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const rm = manager(ctx);
    if (!rm) return null;
    const [plan, comment, cpuMethod, , , , managementMethod, subPlan] = args;
    return runOrFail(56, {
      pending: [1112, 834, 1042], exists: [1112, sysError(86), 320, 1068], method: [1112, sysError(95), 1076],
    }, () => rm.createPlan(
      text(plan) ?? '', text(comment) ?? '', text(managementMethod) ?? text(cpuMethod) ?? 'EMPHASIS', booleanOf(subPlan) ?? false,
    ));
  }
}

class DeletePlan implements IPackageRoutine {
  readonly fullName = `${PACKAGE}.DELETE_PLAN`;
  readonly parameters = ['PLAN'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const rm = manager(ctx);
    if (!rm) return null;
    return runOrFail(126, {
      pending: [1292, 834, 1259], 'missing-plan': [1292, sysError(86), 317, 1265], mandatory: [1292, sysError(86), 335, 1268],
    }, () => rm.deletePlan(text(args[0]) ?? ''));
  }
}

const PLAN_DIRECTIVE_PARAMETERS = [
  'PLAN', 'GROUP_OR_SUBPLAN', 'COMMENT', 'CPU_P1', 'CPU_P2', 'CPU_P3', 'CPU_P4', 'CPU_P5', 'CPU_P6', 'CPU_P7', 'CPU_P8',
  'ACTIVE_SESS_POOL_P1', 'QUEUEING_P1', 'PARALLEL_DEGREE_LIMIT_P1', 'SWITCH_GROUP', 'SWITCH_TIME', 'SWITCH_ESTIMATE',
  'MAX_EST_EXEC_TIME', 'UNDO_POOL', 'MAX_IDLE_TIME', 'MAX_IDLE_BLOCKER_TIME', 'SWITCH_TIME_IN_CALL',
  'MGMT_P1', 'MGMT_P2', 'MGMT_P3', 'MGMT_P4', 'MGMT_P5', 'MGMT_P6', 'MGMT_P7', 'MGMT_P8',
  'SWITCH_IO_MEGABYTES', 'SWITCH_IO_REQS', 'SWITCH_FOR_CALL', 'MAX_UTILIZATION_LIMIT', 'PARALLEL_TARGET_PERCENTAGE',
  'PARALLEL_QUEUE_TIMEOUT', 'PARALLEL_SERVER_LIMIT', 'UTILIZATION_LIMIT', 'SWITCH_IO_LOGICAL', 'SWITCH_ELAPSED_TIME', 'SHARES',
  'PARALLEL_STMT_CRITICAL', 'SESSION_PGA_LIMIT', 'PQ_TIMEOUT_ACTION',
] as const;

const UNENFORCED_DIRECTIVE_LIMITS = [
  'PARALLEL_DEGREE_LIMIT_P1', 'SWITCH_ESTIMATE', 'UNDO_POOL', 'MAX_IDLE_BLOCKER_TIME', 'SWITCH_TIME_IN_CALL', 'SWITCH_IO_MEGABYTES',
  'SWITCH_IO_REQS', 'MAX_UTILIZATION_LIMIT', 'PARALLEL_TARGET_PERCENTAGE', 'PARALLEL_QUEUE_TIMEOUT', 'PARALLEL_SERVER_LIMIT',
  'UTILIZATION_LIMIT', 'SWITCH_IO_LOGICAL', 'SWITCH_ELAPSED_TIME', 'SHARES', 'PARALLEL_STMT_CRITICAL', 'SESSION_PGA_LIMIT',
  'PQ_TIMEOUT_ACTION',
] as const;

class CreatePlanDirective implements IPackageRoutine {
  readonly fullName = `${PACKAGE}.CREATE_PLAN_DIRECTIVE`;
  readonly parameters = PLAN_DIRECTIVE_PARAMETERS;
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const rm = manager(ctx);
    if (!rm) return null;
    const named = (name: typeof PLAN_DIRECTIVE_PARAMETERS[number]): string | undefined => args[PLAN_DIRECTIVE_PARAMETERS.indexOf(name)];
    const mgmt = [1, 2, 3, 4, 5, 6, 7, 8].map(level => numberOrNull(named(`MGMT_P${level}` as 'MGMT_P1')) ?? numberOrNull(named(`CPU_P${level}` as 'CPU_P1')));
    return runOrFail(345, {
      pending: [2131, 834, 1846], 'missing-plan': [2131, sysError(86), 317, 1868], 'missing-object': [2131, sysError(86), 456, 1869],
      exists: [2131, sysError(95), 509, 1870],
    }, () => rm.createPlanDirective({
      plan: text(named('PLAN')) ?? '', groupOrSubplan: text(named('GROUP_OR_SUBPLAN')) ?? '', comment: text(named('COMMENT')) ?? '',
      mgmt, activeSessPool: numberOrNull(named('ACTIVE_SESS_POOL_P1')), queueing: numberOrNull(named('QUEUEING_P1')),
      switchGroup: text(named('SWITCH_GROUP')), switchTime: numberOrNull(named('SWITCH_TIME')),
      switchForCall: booleanOf(named('SWITCH_FOR_CALL')) ?? false,
      maxEstExecTime: numberOrNull(named('MAX_EST_EXEC_TIME')), maxIdleTime: numberOrNull(named('MAX_IDLE_TIME')),
      unenforced: Object.fromEntries(UNENFORCED_DIRECTIVE_LIMITS.flatMap(name => {
        const given = text(named(name));
        if (given === null) return [];
        return [[name, /^-?\d+(\.\d+)?$/.test(given.trim()) ? Number(given) : given.toUpperCase()]];
      })),
    }));
  }
}

class DeletePlanDirective implements IPackageRoutine {
  readonly fullName = `${PACKAGE}.DELETE_PLAN_DIRECTIVE`;
  readonly parameters = ['PLAN', 'GROUP_OR_SUBPLAN'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const rm = manager(ctx);
    if (!rm) return null;
    return runOrFail(524, {
      pending: [2747, 834, 2711], 'missing-directive': [2747, sysError(95), 506, 2727],
    }, () => rm.deletePlanDirective(text(args[0]) ?? '', text(args[1]) ?? ''));
  }
}

class SetConsumerGroupMapping implements IPackageRoutine {
  readonly fullName = `${PACKAGE}.SET_CONSUMER_GROUP_MAPPING`;
  readonly parameters = ['ATTRIBUTE', 'VALUE', 'CONSUMER_GROUP'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const rm = manager(ctx);
    if (!rm) return null;
    const attribute = constantOrText(args[0]);
    if (attribute === null) argumentFailure(ORACLE_ERRORS.ORA_29355, 'ATTRIBUTE', [sysError(86)], 540);
    const value = text(args[1]);
    if (value === null) argumentFailure(ORACLE_ERRORS.ORA_29355, 'VALUE', [sysError(86)], 543);
    return runOrFail(546, {
      pending: [3525, 834, 3435], attribute: [3525, sysError(86), 3456], 'missing-group': [3525, sysError(86), 390, 3492],
    }, () => rm.setConsumerGroupMapping(attribute, value, text(args[2])));
  }
}

class SetConsumerGroupMappingPriorities implements IPackageRoutine {
  readonly fullName = `${PACKAGE}.SET_CONSUMER_GROUP_MAPPING_PRI`;
  readonly parameters = [
    'EXPLICIT', 'ORACLE_USER', 'SERVICE_NAME', 'CLIENT_OS_USER', 'CLIENT_PROGRAM', 'CLIENT_MACHINE', 'MODULE_NAME',
    'MODULE_NAME_ACTION', 'SERVICE_MODULE', 'SERVICE_MODULE_ACTION', 'CLIENT_ID',
  ];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const rm = manager(ctx);
    if (!rm) return null;
    const priorities = this.parameters.map((_, index) => index === 10 ? numberOrNull(args[index]) ?? 11 : numberOrNull(args[index]));
    if (priorities.some(priority => priority === null || !Number.isInteger(priority) || priority < 1 || priority > priorities.length)) {
      throw packageFailure(ORACLE_ERRORS.ORA_29378, ...stackOf([sysError(79)], 628));
    }
    return runOrFail(631, {
      pending: [3594, 834, 3550], 'explicit-priority': [3594, sysError(79), 3554], 'duplicate-priority': [3594, sysError(79), 3586],
    }, () => rm.setConsumerGroupMappingPriorities(priorities as number[]));
  }
}

const PRIVILEGE_CHECK_LINES: Readonly<Record<string, number>> = {
  CREATE_PENDING_AREA: 642, CLEAR_PENDING_AREA: 652, VALIDATE_PENDING_AREA: 662, SUBMIT_PENDING_AREA: 672,
  CREATE_CONSUMER_GROUP: 154, DELETE_CONSUMER_GROUP: 219, CREATE_PLAN: 23, DELETE_PLAN: 119,
  CREATE_PLAN_DIRECTIVE: 335, DELETE_PLAN_DIRECTIVE: 514, SET_CONSUMER_GROUP_MAPPING: 537, SET_CONSUMER_GROUP_MAPPING_PRI: 578,
};

function administersResourceManager({ session, services }: PackageCallContext): boolean {
  const privileges = services.catalog?.getSecurityEngine()?.privileges;
  return session.currentUser === 'SYS' || privileges === undefined
    || privileges.hasSystemPrivilege(session.currentUser, 'ADMINISTER RESOURCE MANAGER', session.getEnabledRoles());
}

function reservedToAdministrators(routine: IPackageRoutine): IPackageRoutine {
  const line = PRIVILEGE_CHECK_LINES[routine.fullName.slice(PACKAGE.length + 1)];
  return {
    fullName: routine.fullName, parameters: routine.parameters, returnType: routine.returnType,
    invoke: (args, ctx) => {
      if (!administersResourceManager(ctx)) throw packageFailure(ORACLE_ERRORS.ORA_56713, withinPackage('DBMS_RMIN', 6), withinPackage(PACKAGE, line));
      return routine.invoke(args, ctx);
    },
  };
}

export class DbmsResourceManager {
  static register(): void {
    for (const routine of [
      new CreatePendingArea(), new ClearPendingArea(), new ValidatePendingArea(), new SubmitPendingArea(),
      new CreateConsumerGroup(), new DeleteConsumerGroup(), new CreatePlan(), new DeletePlan(),
      new CreatePlanDirective(), new DeletePlanDirective(), new SetConsumerGroupMapping(), new SetConsumerGroupMappingPriorities(),
    ]) builtinPackageRegistry.register(reservedToAdministrators(routine));
  }
}
