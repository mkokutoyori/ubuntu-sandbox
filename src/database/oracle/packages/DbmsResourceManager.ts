import { builtinPackageRegistry, type IPackageRoutine, type PackageCallContext } from './PackageRegistry';
import { MAPPING_ATTRIBUTES, OTHER_GROUPS, ResourceManagerRefusal, SYS_GROUP, type ResourceManager, type ResourceManagerCheck } from '../resource/ResourceManager';
import { packageFailure, withinPackage } from './packageFailure';
import { nullableArgument } from './packageArguments';
import { CHANGED_DIRECTIVE_PARAMETERS, DirectiveArguments, PLAN_DIRECTIVE_PARAMETERS, type DirectiveRefusal } from './planDirectiveArguments';
import { mayBeSwitchedTo, requireSwitchTarget, RESOURCE_MANAGER_PRIVILEGE } from '../resource/ConsumerGroupPrivileges';
import { OracleError } from '../../engine/types/DatabaseError';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';

const PACKAGE = 'DBMS_RESOURCE_MANAGER';
const INTERNALS = 'DBMS_RMIN_SYS';
const SYS_ERROR = 'DBMS_SYS_ERROR';
export const PRIVILEGE_INTERNALS = 'DBMS_RMIN';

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
    return runOrFail(rm.changesPending ? 669 : 664, {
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
    return runOrFail(rm.changesPending ? 679 : 674, {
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

function directiveRefusal(entryLine: number, packageLine: number, enclosing: readonly Frame[] = []): DirectiveRefusal {
  return (message, line, ...frames) => {
    throw packageFailure(message, ...stackOf([...enclosing, entryLine, sysError(line), ...frames], packageLine));
  };
}

class CreatePlanDirective implements IPackageRoutine {
  readonly fullName = `${PACKAGE}.CREATE_PLAN_DIRECTIVE`;
  readonly parameters = PLAN_DIRECTIVE_PARAMETERS;
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const rm = manager(ctx);
    if (!rm) return null;
    const given = new DirectiveArguments(args, null, directiveRefusal(2131, 345));
    const [plan, groupOrSubplan] = [given.text('PLAN') ?? '', given.text('GROUP_OR_SUBPLAN') ?? ''];
    return runOrFail(345, {
      pending: [2131, 834, 1846], 'missing-plan': [2131, sysError(86), 317, 1868], 'missing-object': [2131, sysError(86), 456, 1869],
      exists: [2131, sysError(95), 509, 1870], 'missing-group': [2131, sysError(86), 390, 2060],
    }, () => {
      rm.requireNewDirective(plan, groupOrSubplan);
      const change = given.change(group => rm.requirePendingGroup(group));
      rm.createPlanDirective({ ...change, plan, groupOrSubplan, comment: change.comment ?? '', unenforced: definedOnly(change.unenforced) });
    });
  }
}

function definedOnly(values: Readonly<Record<string, number | string | null>>): Record<string, number | string> {
  return Object.fromEntries(Object.entries(values).filter((entry): entry is [string, number | string] => entry[1] !== null));
}

class UpdatePlanDirective implements IPackageRoutine {
  readonly fullName = `${PACKAGE}.UPDATE_PLAN_DIRECTIVE`;
  readonly parameters = CHANGED_DIRECTIVE_PARAMETERS;
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const rm = manager(ctx);
    if (!rm) return null;
    return runOrFail(461, {
      pending: [2690, 834, 2239], 'missing-plan': [2690, sysError(86), 317, 2250], 'missing-object': [2690, sysError(86), 456, 2251],
      'missing-directive': [2690, sysError(95), 506, 2252], 'mandatory-directive': [2690, sysError(95), 526, 2255],
      'missing-group': [2690, sysError(86), 390, 2602],
    }, () => {
      const existing = rm.directiveToUpdate(text(args[0]) ?? '', text(args[1]) ?? '');
      rm.updatePlanDirective(existing, new DirectiveArguments(args, existing, directiveRefusal(2690, 461)).change(group => rm.requirePendingGroup(group)));
    });
  }
}

class UpdatePlan implements IPackageRoutine {
  readonly fullName = `${PACKAGE}.UPDATE_PLAN`;
  readonly parameters = [
    'PLAN', 'NEW_COMMENT', 'NEW_CPU_MTH', 'NEW_ACTIVE_SESS_POOL_MTH', 'NEW_PARALLEL_DEGREE_LIMIT_MTH', 'NEW_QUEUEING_MTH',
    'NEW_MGMT_MTH', 'NEW_SUB_PLAN', 'NEW_MAX_IOPS', 'NEW_MAX_MBPS',
  ];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const rm = manager(ctx);
    if (!rm) return null;
    return runOrFail(104, {
      pending: [1242, 834, 1141], 'missing-plan': [1242, sysError(86), 317, 1156], mandatory: [1242, sysError(86), 335, 1159],
      method: [1242, sysError(95), 1169],
    }, () => rm.updatePlan(text(args[0]) ?? '', { comment: text(args[1]), method: text(args[6]) ?? text(args[2]), subPlan: booleanOf(args[7]) }));
  }
}

class UpdateConsumerGroup implements IPackageRoutine {
  readonly fullName = `${PACKAGE}.UPDATE_CONSUMER_GROUP`;
  readonly parameters = ['CONSUMER_GROUP', 'NEW_COMMENT', 'NEW_CPU_MTH', 'NEW_MGMT_MTH', 'NEW_CATEGORY'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const rm = manager(ctx);
    if (!rm) return null;
    return runOrFail(207, {
      pending: [1595, 834, 1524], 'missing-group': [1595, sysError(86), 390, 1541], mandatory: [1595, sysError(86), 408, 1544],
      method: [1595, sysError(95), 1562], category: [1595, sysError(86), 543, 1575],
    }, () => rm.updateConsumerGroup(text(args[0]) ?? '', { comment: text(args[1]), method: text(args[3]) ?? text(args[2]), category: text(args[4]) }));
  }
}

class DeletePlanCascade implements IPackageRoutine {
  readonly fullName = `${PACKAGE}.DELETE_PLAN_CASCADE`;
  readonly parameters = ['PLAN'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const rm = manager(ctx);
    if (!rm) return null;
    return runOrFail(141, {
      pending: [1430, 834, 1325], 'missing-plan': [1430, sysError(86), 317, 1331], mandatory: [1430, sysError(86), 335, 1333],
      referenced: [1430, sysError(86), 1344], 'several-tops': [1430, sysError(86), 1381, 1381],
    }, () => rm.deletePlanCascade(text(args[0]) ?? ''));
  }
}

const SIMPLE_PLAN_GROUPS = [1, 2, 3, 4, 5, 6, 7, 8] as const;
const SIMPLE_PLAN_GROUP_LINES = [981, 997, 1014, 1031, 1048, 1065, 1082, 1099] as const;
const SIMPLE_PLAN_SYS_GROUP_LINE = 1135;
const SIMPLE_PLAN_OTHER_GROUPS_LINE = 1152;
const SIMPLE_PLAN_HANDLER: Frame = [PACKAGE, 1175];

function reservedShare(total: number, divisor: number): number {
  return total > 0 ? Math.max(1, Math.trunc(total / divisor)) : 0;
}

class CreateSimplePlan implements IPackageRoutine {
  readonly fullName = `${PACKAGE}.CREATE_SIMPLE_PLAN`;
  readonly parameters = [
    'SIMPLE_PLAN', ...SIMPLE_PLAN_GROUPS.flatMap(n => [`CONSUMER_GROUP${n}`, `GROUP${n}_CPU`]), ...SIMPLE_PLAN_GROUPS.map(n => `GROUP${n}_PERCENT`),
  ];

  invoke(args: string[], ctx: PackageCallContext): string | null {
    const rm = manager(ctx);
    if (!rm) return null;
    const named = (name: string): string | null => text(args[this.parameters.indexOf(name)]);
    const missing = (name: string, line: number): never => argumentFailure(ORACLE_ERRORS.ORA_29355, name, [SIMPLE_PLAN_HANDLER, sysError(86)], line);
    const plan = named('SIMPLE_PLAN') ?? missing('SIMPLE_PLAN', 866);
    const groups = SIMPLE_PLAN_GROUPS.map(n => named(`CONSUMER_GROUP${n}`)?.toUpperCase() ?? null);
    const count = groups.reduce((last, group, index) => (group === null ? last : index + 1), 0);
    const unnamed = groups.slice(0, Math.max(1, count)).indexOf(null);
    if (unnamed >= 0) missing(`CONSUMER_GROUP${unnamed + 1}`, unnamed === 0 ? 955 : 962);
    const members = groups.slice(0, count).map((group, index) => ({
      group: group!, share: this.shareGiven(named, SIMPLE_PLAN_GROUPS[index]), comment: `Group ${index + 1}`, line: SIMPLE_PLAN_GROUP_LINES[index],
    }));
    const total = members.reduce((sum, { share }) => sum + share, 0);
    const reserved = [
      { group: SYS_GROUP, share: reservedShare(total, 2), comment: 'Sys group', line: SIMPLE_PLAN_SYS_GROUP_LINE },
      { group: OTHER_GROUPS, share: reservedShare(total, 20), comment: 'Other groups', line: SIMPLE_PLAN_OTHER_GROUPS_LINE },
    ].filter(({ group }) => !groups.includes(group));
    rm.createPendingArea();
    try {
      this.build(rm, plan, [...members, ...reserved]);
    } finally {
      rm.clearPendingArea();
    }
    return null;
  }

  private shareGiven(named: (name: string) => string | null, group: number): number {
    const given = Number(named(`GROUP${group}_CPU`) ?? named(`GROUP${group}_PERCENT`) ?? 0);
    return given === -1 ? 0 : given;
  }

  private build(rm: ResourceManager, plan: string, members: ReadonlyArray<{ group: string; share: number; comment: string; line: number }>): void {
    runOrFail(969, {
      exists: [SIMPLE_PLAN_HANDLER, [PACKAGE, 819], 1112, sysError(86), 320, 1068, [PACKAGE, 56], [PACKAGE, 812]],
    }, () => rm.createPlan(plan, 'Simple plan', 'RATIO', false));
    for (const { group, share, comment, line } of members) {
      runOrFail(line, { exists: [SIMPLE_PLAN_HANDLER, 2131, sysError(95), 509, 1870, [PACKAGE, 345]] }, () => {
        if (!rm.pendingObjectExists(group)) rm.createConsumerGroup(group, comment, 'ROUND-ROBIN', 'OTHER');
        rm.requireNewDirective(plan, group);
        const values = PLAN_DIRECTIVE_PARAMETERS.map(name => (name === 'MGMT_P1' ? String(share) : ''));
        const change = new DirectiveArguments(values, null, (message, sysErrorLine, ...frames) => {
          throw packageFailure(message, ...stackOf([SIMPLE_PLAN_HANDLER, 2131, sysError(sysErrorLine), ...frames, [PACKAGE, 345]], line));
        }).change(() => undefined);
        rm.createPlanDirective({ ...change, plan, groupOrSubplan: group, comment, unenforced: {} });
      });
    }
    rm.submitPendingArea();
  }
}

class SetInitialConsumerGroup implements IPackageRoutine {
  readonly fullName = `${PACKAGE}.SET_INITIAL_CONSUMER_GROUP`;
  readonly parameters = ['USER', 'CONSUMER_GROUP'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const rm = manager(ctx);
    const { catalog, consumerGroups } = ctx.services;
    if (!rm || !catalog) return null;
    const user = (text(args[0]) ?? '').toUpperCase();
    const frames: readonly Frame[] = [[PACKAGE, 722], [PRIVILEGE_INTERNALS, 93], [PRIVILEGE_INTERNALS, 120]];
    return runOrFail(709, { 'missing-group': frames, 'missing-user': frames, 'switch-privilege': frames }, () => {
      const group = rm.requireSwitchableGroup(text(args[1]) ?? '');
      if (!catalog.userExists(user)) throw new ResourceManagerRefusal('missing-user', [oracleError(ORACLE_ERRORS.ORA_29393, user)]);
      if (!mayBeSwitchedTo(rm, catalog, user, group)) throw new ResourceManagerRefusal('switch-privilege', [oracleError(ORACLE_ERRORS.ORA_29399, user, group)]);
      rm.setInitialConsumerGroup(user, group);
      consumerGroups?.remapAll();
    });
  }
}

class SwitchConsumerGroupForSession implements IPackageRoutine {
  readonly fullName = `${PACKAGE}.SWITCH_CONSUMER_GROUP_FOR_SESS`;
  readonly parameters = ['SESSION_ID', 'SESSION_SERIAL', 'CONSUMER_GROUP'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const rm = manager(ctx);
    const { consumerGroups } = ctx.services;
    if (!rm || !consumerGroups) return null;
    const [sid, serial] = [Number(args[0]), Number(args[1])];
    const group = (text(args[2]) ?? '').toUpperCase();
    return runOrFail(756, { 'missing-session': [4524, 4547], 'missing-group': [4524, 4547], 'other-groups-target': [4524, 4547] }, () => {
      if (!consumerGroups.isOpen(sid, serial)) throw new ResourceManagerRefusal('missing-session', [oracleError(ORACLE_ERRORS.ORA_29394, sid, serial)]);
      requireSwitchTarget(rm, group);
      consumerGroups.switchSession(sid, group);
    });
  }
}

class SwitchConsumerGroupForUser implements IPackageRoutine {
  readonly fullName = `${PACKAGE}.SWITCH_CONSUMER_GROUP_FOR_USER`;
  readonly parameters = ['USER', 'CONSUMER_GROUP'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const rm = manager(ctx);
    const { consumerGroups } = ctx.services;
    if (!rm || !consumerGroups) return null;
    const user = (text(args[0]) ?? '').toUpperCase();
    const group = (text(args[1]) ?? '').toUpperCase();
    return runOrFail(743, { 'missing-user': [4493, 4519], 'missing-group': [4493, 4519], 'other-groups-target': [4493, 4519] }, () => {
      const sessions = consumerGroups.sessionsOf(user);
      if (sessions.length === 0) throw new ResourceManagerRefusal('missing-user', [oracleError(ORACLE_ERRORS.ORA_29393, user)]);
      requireSwitchTarget(rm, group);
      for (const sid of sessions) consumerGroups.switchSession(sid, group);
    });
  }
}

class SwitchPlan implements IPackageRoutine {
  readonly fullName = `${PACKAGE}.SWITCH_PLAN`;
  readonly parameters = ['PLAN_NAME', 'SID', 'ALLOW_SCHEDULER_PLAN_SWITCHES'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const plan = text(args[0]) ?? '';
    const sid = text(args[1]) ?? '*';
    const forced = booleanOf(args[2]) === false && plan !== '' ? 'FORCE:' : '';
    const quoted = (value: string): string => `'${value.replace(/'/g, "''")}'`;
    try {
      ctx.services.alterSystem?.(`resource_manager_plan = ${quoted(`${forced}${plan}`)} SID = ${quoted(sid)}`);
    } catch (failure) {
      if (!(failure instanceof OracleError)) throw failure;
      const [first, ...reasons] = failure.message.split('\n');
      throw packageFailure(first, withinPackage(PACKAGE, 789), ...reasons, withinPackage('DBMS_SQL', 1721), withinPackage(PACKAGE, 783));
    }
    return null;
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
  UPDATE_PLAN: 82, UPDATE_CONSUMER_GROUP: 193, UPDATE_PLAN_DIRECTIVE: 451, DELETE_PLAN_CASCADE: 135, SET_INITIAL_CONSUMER_GROUP: 686,
  SWITCH_CONSUMER_GROUP_FOR_SESS: 754, SWITCH_CONSUMER_GROUP_FOR_USER: 734, CREATE_SIMPLE_PLAN: 862, CREATE_PLAN_DIRECTIVE: 335, DELETE_PLAN_DIRECTIVE: 514, SET_CONSUMER_GROUP_MAPPING: 537, SET_CONSUMER_GROUP_MAPPING_PRI: 578,
};

export function administersResourceManager({ session, services }: PackageCallContext): boolean {
  const privileges = services.catalog?.getSecurityEngine()?.privileges;
  return session.currentUser === 'SYS' || privileges === undefined
    || privileges.hasSystemPrivilege(session.currentUser, RESOURCE_MANAGER_PRIVILEGE, session.getEnabledRoles());
}

function reservedToAdministrators(routine: IPackageRoutine): IPackageRoutine {
  const line = PRIVILEGE_CHECK_LINES[routine.fullName.slice(PACKAGE.length + 1)];
  return {
    fullName: routine.fullName, parameters: routine.parameters, returnType: routine.returnType,
    invoke: (args, ctx) => {
      if (!administersResourceManager(ctx)) {
        const refused = [withinPackage(PRIVILEGE_INTERNALS, 6), withinPackage(PACKAGE, line)];
        const handler = [withinPackage(PRIVILEGE_INTERNALS, 6), withinPackage(PACKAGE, 652), withinPackage(PACKAGE, 1174), ORACLE_ERRORS.ORA_56713];
        throw packageFailure(ORACLE_ERRORS.ORA_56713, ...(routine instanceof CreateSimplePlan ? handler : []), ...refused);
      }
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
      new UpdatePlan(), new UpdateConsumerGroup(), new UpdatePlanDirective(), new DeletePlanCascade(), new CreateSimplePlan(),
      new SetInitialConsumerGroup(), new SwitchConsumerGroupForSession(), new SwitchConsumerGroupForUser(),
    ]) builtinPackageRegistry.register(reservedToAdministrators(routine));
    builtinPackageRegistry.register(new SwitchPlan());
  }
}
