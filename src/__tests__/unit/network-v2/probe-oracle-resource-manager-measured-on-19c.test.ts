/**
 * The Resource Manager as Oracle 19c (19.9.1, container ora19x) runs it: its seeded catalogue, the pending area of
 * DBMS_RESOURCE_MANAGER, the session-to-group mappings and their priorities, the plan named by resource_manager_plan,
 * and the views that show all of it.
 *
 * Measured on the real database:
 * - the catalogue holds 18 consumer groups (ROUND-ROBIN), 11 plans and 47 directives: DEFAULT_PLAN gives SYS_GROUP 90,
 *   OTHER_GROUPS 9 and ORA$AUTOTASK 1; six mappings (SYS and SYSTEM to SYS_GROUP, four ORACLE_FUNCTION rows);
 * - DBA_RSRC_MAPPING_PRIORITY: EXPLICIT 1, SERVICE_MODULE_ACTION 2 ... CLIENT_ID 11;
 * - every change needs CREATE_PENDING_AREA (ORA-29371 otherwise), shows as a PENDING row of the DBA_RSRC_* views next to
 *   the current one, and a second CREATE_PENDING_AREA starts the area afresh; SUBMIT validates (ORA-29377, ORA-29382 with
 *   ORA-29375 or ORA-29368) and a failed SUBMIT keeps the area;
 * - the errors of each routine come with their ORA-06512 stack through DBMS_RMIN_SYS, copied line for line;
 * - an empty resource_manager_plan is INTERNAL_PLAN (V$RSRC_PLAN: CPU_MANAGED OFF, FIFO); a plan that does not exist is
 *   refused with ORA-02097 and ORA-07452;
 * - a session takes the group of the first mapping in priority order, with no switch privilege needed, or its initial
 *   group (DBA_USERS.INITIAL_RSRC_CONSUMER_GROUP: the ORACLE_USER mapping, else DEFAULT_CONSUMER_GROUP); a group that has
 *   no directive in the active plan gives OTHER_GROUPS, so SYS is in SYS_GROUP under INTERNAL_PLAN and DEFAULT_PLAN;
 * - changing the plan or submitting a mapping moves the sessions already open;
 * - V$RSRC_SESSION_INFO names the mapping attribute that matched; V$RSRC_CONSUMER_GROUP lists the groups of the plan with
 *   _ORACLE_BACKGROUND_GROUP_, in name order.
 *
 * The simulator had an invented catalogue (DEFAULT_PLAN at 75/20/5, groups in EMPHASIS), no pending area, no mapping API,
 * a mapping precedence of its own, a top plan stuck on DEFAULT_PLAN whatever the parameter said, static V$RSRC_* views and a
 * DBA_RSRC_MAPPINGS view that 19c does not have.
 *
 * Discriminated with `git stash push -- src/database`: 19 of the 21 cases fail. Two pass either way:
 * - the WITNESS that DBA_RSRC_PLANS lists DEFAULT_PLAN and INTERNAL_PLAN;
 * - SYS in SYS_GROUP and the user in OTHER_GROUPS under INTERNAL_PLAN: the old engine gave the same two answers, SYS
 *   through its fixed mapping and the user because its mapping, unreachable from SQL, was never created.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { getOracleDatabase } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';

function buildServer(): LinuxServer {
  const server = new LinuxServer('linux-server', 'srv-oracle', 0, 0);
  getOracleDatabase(server.id);
  return server;
}

async function run(server: LinuxServer, credentials: string, lines: string[]): Promise<string[]> {
  const body = ['SET LINESIZE 300 PAGESIZE 0 FEEDBACK OFF HEADING OFF TRIMSPOOL ON', ...lines, 'EXIT'].join('\n');
  const out = String(await server.executeCommand(`sqlplus -s ${credentials} <<'EOF'\n${body}\nEOF`));
  return out.split('\n').map(line => line.trim()).filter(line => line !== '');
}

const sys = (server: LinuxServer, lines: string[]): Promise<string[]> => run(server, '/ as sysdba', lines);
const oraLines = (lines: string[]): string[] => lines.filter(line => line.startsWith('ORA-'));
const answers = (lines: string[]): string[] => lines.filter(line => !/^(BEGIN |\*$|ERROR at line|ORA-06512)/.test(line));
const exec = (call: string): string => `EXEC DBMS_RESOURCE_MANAGER.${call};`;

async function withUsers(server: LinuxServer): Promise<void> {
  await sys(server, [
    'CREATE USER zzc IDENTIFIED BY "Zz_pass1";', 'GRANT CREATE SESSION, SELECT ANY DICTIONARY TO zzc;',
    'CREATE USER zzd IDENTIFIED BY "Zz_pass1";', 'GRANT CREATE SESSION, SELECT ANY DICTIONARY TO zzd;',
  ]);
}

async function zzPlan(server: LinuxServer, mappings: string[]): Promise<void> {
  await sys(server, [
    exec('CREATE_PENDING_AREA'),
    exec("CREATE_CONSUMER_GROUP('ZZ_SQLPLUS_GRP','sqlplus')"), exec("CREATE_CONSUMER_GROUP('ZZ_CLIENT_GRP','client')"),
    exec("CREATE_CONSUMER_GROUP('ZZ_OUT_GRP','not in plan')"), exec("CREATE_PLAN('ZZ_PLAN','zz')"),
    exec("CREATE_PLAN_DIRECTIVE(plan=>'ZZ_PLAN', group_or_subplan=>'ZZ_SQLPLUS_GRP', comment=>'x', mgmt_p1=>50)"),
    exec("CREATE_PLAN_DIRECTIVE(plan=>'ZZ_PLAN', group_or_subplan=>'ZZ_CLIENT_GRP', comment=>'x', mgmt_p1=>0)"),
    exec("CREATE_PLAN_DIRECTIVE(plan=>'ZZ_PLAN', group_or_subplan=>'OTHER_GROUPS', comment=>'x', mgmt_p1=>50)"),
    ...mappings.map(mapping => exec(`SET_CONSUMER_GROUP_MAPPING(${mapping})`)),
    exec('SUBMIT_PENDING_AREA'),
  ]);
}

const MY_GROUP = "SELECT resource_consumer_group FROM v$session WHERE sid = sys_context('USERENV','SID');";

function openGroupReader(server: LinuxServer): () => string[] {
  const open = SqlPlusSubShell.create(server, ['-s', 'zzd/Zz_pass1']).subShell;
  open.processLine('SET HEADING OFF FEEDBACK OFF');
  return () => open.processLine(MY_GROUP).output.map(line => line.trim()).filter(line => line !== '');
}

beforeEach(() => {
  resetCounters();
  MACAddress.resetCounter();
  resetDeviceCounters();
  Logger.reset();
  EquipmentRegistry.resetInstance();
});

describe('the seeded catalogue of 19c', () => {
  it('WITNESS: DBA_RSRC_PLANS lists DEFAULT_PLAN and INTERNAL_PLAN', async () => {
    const plans = await sys(buildServer(), ["SELECT plan FROM dba_rsrc_plans WHERE plan IN ('DEFAULT_PLAN','INTERNAL_PLAN') ORDER BY plan;"]);
    expect(plans).toEqual(['DEFAULT_PLAN', 'INTERNAL_PLAN']);
  });

  it('DEFAULT_PLAN gives SYS_GROUP 90, OTHER_GROUPS 9, ORA$AUTOTASK 1, and the catalogue counts 11 plans and 47 directives', async () => {
    const server = buildServer();
    expect(await sys(server, [
      "SELECT group_or_subplan || ' ' || mgmt_p1 || ' ' || cpu_p1 || ' ' || mandatory FROM dba_rsrc_plan_directives WHERE plan = 'DEFAULT_PLAN' ORDER BY mgmt_p1 DESC;",
      "SELECT COUNT(*) || ' ' || SUM(num_plan_directives) FROM dba_rsrc_plans;",
      "SELECT group_or_subplan || ' ' || switch_group || ' ' || switch_time || ' ' || switch_for_call FROM dba_rsrc_plan_directives WHERE switch_group IS NOT NULL;",
    ])).toEqual(['SYS_GROUP 90 90 NO', 'OTHER_GROUPS 9 9 NO', 'ORA$AUTOTASK 1 1 NO', '11 47', 'INTERACTIVE_GROUP BATCH_GROUP 60 TRUE']);
  });

  it('the 18 consumer groups are ROUND-ROBIN, with the categories and mandatory flags of 19c', async () => {
    expect(await sys(buildServer(), [
      "SELECT COUNT(*) || ' ' || COUNT(DISTINCT cpu_method) || ' ' || MAX(cpu_method) FROM dba_rsrc_consumer_groups;",
      "SELECT consumer_group || ' ' || category || ' ' || mandatory || ' ' || internal_use || ' ' || consumer_group_id FROM dba_rsrc_consumer_groups WHERE consumer_group IN ('ORA$AUTOTASK','OTHER_GROUPS','LOW_GROUP') ORDER BY consumer_group;",
    ])).toEqual(['18 1 ROUND-ROBIN', 'LOW_GROUP OTHER NO NO 19646', 'ORA$AUTOTASK MAINTENANCE YES NO 19641', 'OTHER_GROUPS OTHER YES NO 19643']);
  });

  it('six mappings are seeded, and DBA_RSRC_MAPPING_PRIORITY gives the priorities of 19c', async () => {
    expect(await sys(buildServer(), [
      "SELECT attribute || ' ' || value || ' ' || consumer_group || ' [' || status || ']' FROM dba_rsrc_group_mappings ORDER BY attribute, value;",
      "SELECT attribute || ' ' || priority FROM dba_rsrc_mapping_priority ORDER BY priority;",
    ])).toEqual([
      'ORACLE_FUNCTION BACKUP BATCH_GROUP []', 'ORACLE_FUNCTION COPY BATCH_GROUP []', 'ORACLE_FUNCTION DATALOAD ETL_GROUP []',
      'ORACLE_FUNCTION INMEMORY ORA$AUTOTASK []', 'ORACLE_USER SYS SYS_GROUP []', 'ORACLE_USER SYSTEM SYS_GROUP []',
      'EXPLICIT 1', 'SERVICE_MODULE_ACTION 2', 'SERVICE_MODULE 3', 'MODULE_NAME_ACTION 4', 'MODULE_NAME 5', 'SERVICE_NAME 6',
      'ORACLE_USER 7', 'CLIENT_PROGRAM 8', 'CLIENT_OS_USER 9', 'CLIENT_MACHINE 10', 'CLIENT_ID 11',
    ]);
  });

  it('DBA_RSRC_MAPPINGS does not exist in 19c', async () => {
    expect(oraLines(await sys(buildServer(), ['SELECT COUNT(*) FROM dba_rsrc_mappings;']))).toEqual(['ORA-00942: table or view does not exist']);
  });
});

describe('the pending area', () => {
  it('every change outside a pending area is refused with ORA-29371 and the stack of its routine', async () => {
    const server = buildServer();
    expect(oraLines(await sys(server, [exec("SET_CONSUMER_GROUP_MAPPING('ORACLE_USER','ZZC','SYS_GROUP')")]))).toEqual([
      'ORA-29371: pending area is not active',
      'ORA-06512: at "SYS.DBMS_RMIN_SYS", line 3525', 'ORA-06512: at "SYS.DBMS_RMIN_SYS", line 834',
      'ORA-06512: at "SYS.DBMS_RMIN_SYS", line 3435', 'ORA-06512: at "SYS.DBMS_RESOURCE_MANAGER", line 546', 'ORA-06512: at line 1',
    ]);
    expect(oraLines(await sys(server, [exec("CREATE_CONSUMER_GROUP('ZZ_X','x')"), exec('SUBMIT_PENDING_AREA'), exec('CLEAR_PENDING_AREA')]))).toEqual([
      'ORA-29371: pending area is not active',
      'ORA-06512: at "SYS.DBMS_RMIN_SYS", line 1503', 'ORA-06512: at "SYS.DBMS_RMIN_SYS", line 834',
      'ORA-06512: at "SYS.DBMS_RMIN_SYS", line 1453', 'ORA-06512: at "SYS.DBMS_RESOURCE_MANAGER", line 175', 'ORA-06512: at line 1',
      'ORA-29371: pending area is not active',
      'ORA-06512: at "SYS.DBMS_RMIN_SYS", line 3699', 'ORA-06512: at "SYS.DBMS_RMIN_SYS", line 3809',
      'ORA-06512: at "SYS.DBMS_RMIN_SYS", line 4451', 'ORA-06512: at "SYS.DBMS_RESOURCE_MANAGER", line 674', 'ORA-06512: at line 1',
    ]);
  });

  it('a pending change shows as a PENDING row next to the current ones, and a second CREATE_PENDING_AREA starts afresh', async () => {
    const server = buildServer();
    expect(await sys(server, [
      exec('CREATE_PENDING_AREA'),
      exec("SET_CONSUMER_GROUP_MAPPING('oracle_user','zzd','sys_group')"),
      exec("SET_CONSUMER_GROUP_MAPPING(DBMS_RESOURCE_MANAGER.CLIENT_MACHINE,'somehost','SYS_GROUP')"),
      "SELECT attribute || ' ' || value || ' ' || consumer_group || ' [' || status || ']' FROM dba_rsrc_group_mappings WHERE consumer_group = 'SYS_GROUP' ORDER BY attribute, value, status;",
      "SELECT COUNT(*) || ' ' || status FROM dba_rsrc_consumer_groups GROUP BY status ORDER BY status;",
      exec('CREATE_PENDING_AREA'),
      "SELECT COUNT(*) FROM dba_rsrc_group_mappings WHERE value IN ('ZZD','SOMEHOST');",
    ])).toEqual([
      'CLIENT_MACHINE SOMEHOST SYS_GROUP [PENDING]', 'ORACLE_USER SYS SYS_GROUP [PENDING]', 'ORACLE_USER SYS SYS_GROUP []',
      'ORACLE_USER SYSTEM SYS_GROUP [PENDING]', 'ORACLE_USER SYSTEM SYS_GROUP []', 'ORACLE_USER ZZD SYS_GROUP [PENDING]',
      '18 PENDING', '18', '0',
    ]);
  });

  it('SUBMIT refuses a top plan without OTHER_GROUPS and a level above 100, and a failed SUBMIT keeps the area', async () => {
    const server = buildServer();
    const out = await sys(server, [
      exec('CREATE_PENDING_AREA'), exec("CREATE_PLAN('ZZ_P2','x')"),
      exec("CREATE_PLAN_DIRECTIVE(plan=>'ZZ_P2', group_or_subplan=>'SYS_GROUP', comment=>'x', mgmt_p1=>80)"),
      exec('SUBMIT_PENDING_AREA'),
      "SELECT plan || ' [' || status || ']' FROM dba_rsrc_plans WHERE plan = 'ZZ_P2';",
      exec("CREATE_PLAN_DIRECTIVE(plan=>'ZZ_P2', group_or_subplan=>'OTHER_GROUPS', comment=>'x', mgmt_p1=>30)"),
      exec('VALIDATE_PENDING_AREA'),
    ]);
    expect(out.filter(line => line.startsWith('ORA-') || line.startsWith('ZZ_P2'))).toEqual([
      'ORA-29377: consumer group OTHER_GROUPS is not part of top-plan ZZ_P2',
      'ORA-06512: at "SYS.DBMS_RMIN_SYS", line 3743', 'ORA-06512: at "SYS.DBMS_SYS_ERROR", line 95',
      'ORA-06512: at "SYS.DBMS_RMIN_SYS", line 3733', 'ORA-06512: at "SYS.DBMS_RMIN_SYS", line 3794',
      'ORA-06512: at "SYS.DBMS_RMIN_SYS", line 3806', 'ORA-06512: at "SYS.DBMS_RMIN_SYS", line 4451',
      'ORA-06512: at "SYS.DBMS_RESOURCE_MANAGER", line 679', 'ORA-06512: at line 1',
      'ZZ_P2 [PENDING]',
      'ORA-29382: validation of pending area failed', 'ORA-29375: sum of values 110 for level 1, plan ZZ_P2 exceeds 100',
      'ORA-06512: at "SYS.DBMS_RMIN_SYS", line 3699', 'ORA-06512: at "SYS.DBMS_RMIN_SYS", line 3809',
      'ORA-06512: at "SYS.DBMS_RESOURCE_MANAGER", line 669', 'ORA-06512: at line 1',
    ]);
  });

  it('SUBMIT refuses a mapping whose group was deleted in the area', async () => {
    const out = await sys(buildServer(), [
      exec('CREATE_PENDING_AREA'), exec("CREATE_CONSUMER_GROUP('ZZ_TMP','x')"),
      exec("SET_CONSUMER_GROUP_MAPPING('CLIENT_PROGRAM','XPROG','ZZ_TMP')"), exec("DELETE_CONSUMER_GROUP('ZZ_TMP')"),
      exec('SUBMIT_PENDING_AREA'),
    ]);
    expect(oraLines(out).slice(0, 2)).toEqual(['ORA-29382: validation of pending area failed', 'ORA-29368: consumer group ZZ_TMP does not exist']);
  });

  it('the object routines refuse with the errors of 19c', async () => {
    const out = oraLines(await sys(buildServer(), [
      exec('CREATE_PENDING_AREA'),
      exec("CREATE_CONSUMER_GROUP('SYS_GROUP','x')"), exec("CREATE_PLAN('DEFAULT_PLAN','x')"),
      exec("DELETE_CONSUMER_GROUP('OTHER_GROUPS')"), exec("DELETE_PLAN('DEFAULT_PLAN')"), exec("DELETE_CONSUMER_GROUP('NOPE_GRP')"),
      exec("DELETE_PLAN('NOPE_PLAN')"),
      exec("CREATE_PLAN_DIRECTIVE(plan=>'DEFAULT_PLAN', group_or_subplan=>'NOPE_GRP', comment=>'x')"),
      exec("CREATE_PLAN_DIRECTIVE(plan=>'NOPE_PLAN', group_or_subplan=>'LOW_GROUP', comment=>'x')"),
      exec("CREATE_PLAN_DIRECTIVE(plan=>'DEFAULT_PLAN', group_or_subplan=>'SYS_GROUP', comment=>'x')"),
      exec("DELETE_PLAN_DIRECTIVE('DEFAULT_PLAN','LOW_GROUP')"),
      exec("DELETE_CONSUMER_GROUP('INTERACTIVE_GROUP')"),
      exec("CREATE_CONSUMER_GROUP('ZZ_Y','x', mgmt_mth=>'BOGUS')"), exec("CREATE_CONSUMER_GROUP('ZZ_Z','x', category=>'BOGUS')"),
      exec("CREATE_PLAN('ZZ_Q','x', mgmt_mth=>'BOGUS')"),
    ])).filter(line => !line.startsWith('ORA-06512'));
    expect(out).toEqual([
      'ORA-29357: object SYS_GROUP already exists', 'ORA-29357: object DEFAULT_PLAN already exists',
      'ORA-29386: plan or consumer group OTHER_GROUPS is mandatory and cannot be deleted or modified',
      'ORA-29386: plan or consumer group DEFAULT_PLAN is mandatory and cannot be deleted or modified',
      'ORA-29368: consumer group NOPE_GRP does not exist', 'ORA-29358: resource plan NOPE_PLAN does not exist',
      'ORA-29367: object NOPE_GRP does not exist', 'ORA-29358: resource plan NOPE_PLAN does not exist',
      'ORA-29364: plan directive DEFAULT_PLAN, SYS_GROUP already exists', 'ORA-29362: plan directive DEFAULT_PLAN, LOW_GROUP does not exist',
      'ORA-29381: plan/consumer_group INTERACTIVE_GROUP referred to by another plan and cannot be deleted',
      'ORA-29369: invalid method name BOGUS specified for consumer group ZZ_Y', 'ORA-56716: Category BOGUS does not exist',
      'ORA-29359: invalid method name BOGUS specified for resource plan ZZ_Q',
    ]);
  });

  it('SET_CONSUMER_GROUP_MAPPING checks its arguments as 19c does', async () => {
    const out = oraLines(await sys(buildServer(), [
      exec("SET_CONSUMER_GROUP_MAPPING(NULL,'X','SYS_GROUP')"),
      exec('CREATE_PENDING_AREA'),
      exec("SET_CONSUMER_GROUP_MAPPING('ORACLE_USER',NULL,'SYS_GROUP')"),
      exec("SET_CONSUMER_GROUP_MAPPING('EXPLICIT','X','SYS_GROUP')"),
      exec("SET_CONSUMER_GROUP_MAPPING('ORACLE_USER','ZZC','NO_SUCH_GRP')"),
      exec("SET_CONSUMER_GROUP_MAPPING('PERFORMANCE_CLASS','X','SYS_GROUP')"),
    ]));
    expect(out).toEqual([
      'ORA-29355: NULL or invalid ATTRIBUTE argument specified', 'ORA-06512: at "SYS.DBMS_SYS_ERROR", line 86',
      'ORA-06512: at "SYS.DBMS_RESOURCE_MANAGER", line 540', 'ORA-06512: at line 1',
      'ORA-29355: NULL or invalid VALUE argument specified', 'ORA-06512: at "SYS.DBMS_SYS_ERROR", line 86',
      'ORA-06512: at "SYS.DBMS_RESOURCE_MANAGER", line 543', 'ORA-06512: at line 1',
      'ORA-29355: NULL or invalid EXPLICIT argument specified', 'ORA-06512: at "SYS.DBMS_RMIN_SYS", line 3525',
      'ORA-06512: at "SYS.DBMS_SYS_ERROR", line 86', 'ORA-06512: at "SYS.DBMS_RMIN_SYS", line 3456',
      'ORA-06512: at "SYS.DBMS_RESOURCE_MANAGER", line 546', 'ORA-06512: at line 1',
      'ORA-29368: consumer group NO_SUCH_GRP does not exist', 'ORA-06512: at "SYS.DBMS_RMIN_SYS", line 3525',
      'ORA-06512: at "SYS.DBMS_SYS_ERROR", line 86', 'ORA-06512: at "SYS.DBMS_RMIN_SYS", line 390',
      'ORA-06512: at "SYS.DBMS_RMIN_SYS", line 3492', 'ORA-06512: at "SYS.DBMS_RESOURCE_MANAGER", line 546', 'ORA-06512: at line 1',
    ]);
  });

  it('SET_CONSUMER_GROUP_MAPPING_PRI checks the range, EXPLICIT and duplicates, and SUBMIT applies the new order', async () => {
    const server = buildServer();
    const out = await sys(server, [
      exec('SET_CONSUMER_GROUP_MAPPING_PRI(1,2,3,4,5,6,7,8,9,10,12)'),
      exec('CREATE_PENDING_AREA'),
      exec('SET_CONSUMER_GROUP_MAPPING_PRI(1,2,3,4,5,6,7,8,9,10,10)'),
      exec('SET_CONSUMER_GROUP_MAPPING_PRI(2,1,3,4,5,6,7,8,9,10,11)'),
      exec('SET_CONSUMER_GROUP_MAPPING_PRI(1,8,7,10,9,11,5,4,3,2,6)'),
      "SELECT COUNT(*) FROM dba_rsrc_mapping_priority;",
      exec('SUBMIT_PENDING_AREA'),
      "SELECT attribute || ' ' || priority FROM dba_rsrc_mapping_priority WHERE priority BETWEEN 6 AND 8 ORDER BY priority;",
    ]);
    expect(answers(out)).toEqual([
      'ORA-29378: invalid consumer group mapping priorities', 'ORA-29378: invalid consumer group mapping priorities',
      'ORA-56704: EXPLICIT consumer group mapping priority must be set to 1',
      '22', 'CLIENT_ID 6', 'SERVICE_NAME 7', 'ORACLE_USER 8',
    ]);
  });
});

describe('the plan named by resource_manager_plan', () => {
  it('an empty parameter is INTERNAL_PLAN, a plan that does not exist is refused, and V$RSRC_PLAN follows the parameter', async () => {
    const server = buildServer();
    await zzPlan(server, []);
    expect(await sys(server, [
      "SELECT name || ' ' || is_top_plan || ' ' || cpu_managed || ' ' || parallel_execution_managed FROM v$rsrc_plan;",
      "ALTER SYSTEM SET resource_manager_plan = 'NO_SUCH_PLAN' SCOPE = MEMORY;",
      "ALTER SYSTEM SET resource_manager_plan = 'zz_plan' SCOPE = MEMORY;",
      "SELECT name || ' ' || is_top_plan || ' ' || cpu_managed || ' ' || parallel_execution_managed FROM v$rsrc_plan;",
      "SELECT value FROM v$parameter WHERE name = 'resource_manager_plan';",
    ])).toEqual([
      'INTERNAL_PLAN TRUE OFF FIFO',
      "ALTER SYSTEM SET resource_manager_plan = 'NO_SUCH_PLAN' SCOPE = MEMORY", '*', 'ERROR at line 1:',
      'ORA-02097: parameter cannot be modified because specified value is invalid',
      'ORA-07452: specified resource manager plan does not exist in the data dictionary',
      'ZZ_PLAN TRUE ON FULL', 'zz_plan',
    ]);
  });
});

describe('the group of a session', () => {
  it('SYS is in SYS_GROUP under INTERNAL_PLAN, and a user mapped to a group outside the plan is in OTHER_GROUPS', async () => {
    const server = buildServer();
    await withUsers(server);
    await zzPlan(server, ["'ORACLE_USER','ZZD','ZZ_CLIENT_GRP'"]);
    expect([...await sys(server, [MY_GROUP]), ...await run(server, 'zzd/Zz_pass1', [MY_GROUP])]).toEqual(['SYS_GROUP', 'OTHER_GROUPS']);
  });

  it('under the plan, a mapping applies with no switch privilege, and SYS leaves SYS_GROUP for OTHER_GROUPS', async () => {
    const server = buildServer();
    await withUsers(server);
    await zzPlan(server, ["'ORACLE_USER','ZZD','ZZ_CLIENT_GRP'"]);
    await sys(server, ["ALTER SYSTEM SET resource_manager_plan = 'ZZ_PLAN' SCOPE = MEMORY;"]);
    expect([...await run(server, 'zzd/Zz_pass1', [MY_GROUP]), ...await sys(server, [MY_GROUP])]).toEqual(['ZZ_CLIENT_GRP', 'OTHER_GROUPS']);
  });

  it('MODULE_NAME outranks ORACLE_USER, and a group with no directive in the plan gives OTHER_GROUPS', async () => {
    const server = buildServer();
    await withUsers(server);
    await zzPlan(server, ["'ORACLE_USER','ZZD','ZZ_CLIENT_GRP'", "'MODULE_NAME','SQL*Plus','ZZ_SQLPLUS_GRP'", "'ORACLE_USER','ZZC','ZZ_OUT_GRP'"]);
    await sys(server, ["ALTER SYSTEM SET resource_manager_plan = 'ZZ_PLAN' SCOPE = MEMORY;"]);
    expect(await run(server, 'zzd/Zz_pass1', [MY_GROUP])).toEqual(['ZZ_SQLPLUS_GRP']);
    await sys(server, [exec('CREATE_PENDING_AREA'), exec("SET_CONSUMER_GROUP_MAPPING('MODULE_NAME','SQL*Plus',NULL)"), exec('SUBMIT_PENDING_AREA')]);
    expect(await run(server, 'zzc/Zz_pass1', [MY_GROUP])).toEqual(['OTHER_GROUPS']);
  });

  it('an unmapped session takes its initial group, which DBA_USERS reads from the ORACLE_USER mapping', async () => {
    const server = buildServer();
    await withUsers(server);
    await zzPlan(server, ["'ORACLE_USER','ZZD','ZZ_CLIENT_GRP'"]);
    await sys(server, [
      exec('CREATE_PENDING_AREA'),
      exec("CREATE_PLAN_DIRECTIVE(plan=>'ZZ_PLAN', group_or_subplan=>'DEFAULT_CONSUMER_GROUP', comment=>'x', mgmt_p1=>0)"),
      exec('SUBMIT_PENDING_AREA'), "ALTER SYSTEM SET resource_manager_plan = 'ZZ_PLAN' SCOPE = MEMORY;",
    ]);
    expect([
      ...await run(server, 'zzc/Zz_pass1', [MY_GROUP]),
      ...await sys(server, ["SELECT username || ' ' || initial_rsrc_consumer_group FROM dba_users WHERE username IN ('SYS','ZZC','ZZD') ORDER BY username;"]),
    ]).toEqual(['DEFAULT_CONSUMER_GROUP', 'SYS SYS_GROUP', 'ZZC DEFAULT_CONSUMER_GROUP', 'ZZD ZZ_CLIENT_GRP']);
  });

  it('switching the plan moves a session already open', async () => {
    const server = buildServer();
    await withUsers(server);
    await zzPlan(server, ["'ORACLE_USER','ZZD','ZZ_CLIENT_GRP'"]);
    const group = openGroupReader(server);
    const before = group();
    await sys(server, ["ALTER SYSTEM SET resource_manager_plan = 'ZZ_PLAN' SCOPE = MEMORY;"]);
    expect([...before, ...group()]).toEqual(['OTHER_GROUPS', 'ZZ_CLIENT_GRP']);
  });

  it('submitting a mapping moves a session already open', async () => {
    const server = buildServer();
    await withUsers(server);
    await zzPlan(server, []);
    await sys(server, ["ALTER SYSTEM SET resource_manager_plan = 'ZZ_PLAN' SCOPE = MEMORY;"]);
    const group = openGroupReader(server);
    const before = group();
    await sys(server, [exec('CREATE_PENDING_AREA'), exec("SET_CONSUMER_GROUP_MAPPING('ORACLE_USER','ZZD','ZZ_CLIENT_GRP')"), exec('SUBMIT_PENDING_AREA')]);
    expect([...before, ...group()]).toEqual(['OTHER_GROUPS', 'ZZ_CLIENT_GRP']);
  });
});

describe('the runtime views', () => {
  it('V$RSRC_SESSION_INFO names the mapping that matched, NOT MANAGED under INTERNAL_PLAN', async () => {
    const server = buildServer();
    await withUsers(server);
    await zzPlan(server, ["'ORACLE_USER','ZZD','ZZ_CLIENT_GRP'"]);
    const open = SqlPlusSubShell.create(server, ['-s', 'zzd/Zz_pass1']).subShell;
    open.processLine('SELECT 1 FROM dual;');
    const info = "SELECT s.username || '|' || r.current_consumer_group || '|' || r.mapping_attribute || '|' || r.mapped_consumer_group || '|' || r.state FROM v$rsrc_session_info r JOIN v$session s ON s.sid = r.sid WHERE s.username IN ('SYS','ZZD') ORDER BY s.username;";
    const internal = await sys(server, [info]);
    await sys(server, ["ALTER SYSTEM SET resource_manager_plan = 'ZZ_PLAN' SCOPE = MEMORY;"]);
    expect([...internal, ...await sys(server, [info])]).toEqual([
      'SYS|SYS_GROUP|ORACLE_USER|SYS_GROUP|NOT MANAGED', 'ZZD|OTHER_GROUPS|ORACLE_USER|ZZ_CLIENT_GRP|NOT MANAGED',
      'SYS|OTHER_GROUPS|ORACLE_USER|SYS_GROUP|RUNNING', 'ZZD|ZZ_CLIENT_GRP|ORACLE_USER|ZZ_CLIENT_GRP|WAITING',
    ]);
  });

  it('V$RSRC_CONSUMER_GROUP lists the groups of the active plan and the background group, in name order', async () => {
    const server = buildServer();
    expect(await sys(server, ["SELECT name || ' ' || active_sessions FROM v$rsrc_consumer_group;"])).toEqual([
      'ORA$AUTOTASK 0', 'OTHER_GROUPS 0', 'SYS_GROUP 1',
      `_ORACLE_BACKGROUND_GROUP_ ${getOracleDatabase(server.id).instance.getBackgroundProcesses().length}`,
    ]);
  });
});
