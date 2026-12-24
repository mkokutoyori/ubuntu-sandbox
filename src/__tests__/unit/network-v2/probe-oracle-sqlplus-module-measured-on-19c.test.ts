/**
 * MODULE of a SQL*Plus session, and the consumer group mapping that reads it, measured on Oracle 19c
 * (19.9.1, container ora19x).
 *
 * V$SESSION.MODULE of a session opened by sqlplus:
 * - an ordinary user gets 'SQL*Plus', over bequeath and over TCP alike;
 * - SYS AS SYSDBA keeps the program name, 'sqlplus@<host> (TNS V1-V3)', bequeath and TCP alike.
 * The simulator gave the program name to everyone.
 *
 * With a mapping MODULE_NAME 'SQL*Plus' -> ZZ_SQLPLUS_GRP, real 19c puts the session in ZZ_SQLPLUS_GRP at logon, then
 * moves it to OTHER_GROUPS as soon as DBMS_APPLICATION_INFO.SET_MODULE('other', NULL) changes the module, and
 * MODULE_NAME_ACTION 'app.batch' takes it once SET_MODULE('app','batch') runs.
 * The simulator read the module from a second store, SessionLimitTracker's, that nothing ever wrote. It also
 * evaluated the mapping before the session existed, and never again. And the switcher listened on the bus and the
 * device id the database had at construction: once the database was attached to its server, it heard no connection
 * and no SQL execution at all, so neither the logon mapping nor the switch after SWITCH_TIME ever happened.
 * The mappings are declared as on the real database: in a pending area, under a plan ZZ_PLAN whose directives name
 * the groups, activated through resource_manager_plan.
 *
 * Discriminated with `git stash push -- src/database`: 5 of the 7 cases fail. Two pass either way:
 * - the WITNESS that SYS AS SYSDBA over bequeath has the program name as module;
 * - SYSDBA over TCP, whose module was already the program name.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask, MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { getOracleDatabase } from '@/terminal/commands/database';

const SERVER_IP = '10.20.0.1';
const CLIENT_IP = '10.20.0.2';

interface Lab { server: LinuxServer; client: LinuxServer }

function buildLab(): Lab {
  const server = new LinuxServer('linux-server', 'srv-oracle', 0, 0);
  const client = new LinuxServer('linux-server', 'client', 0, 0);
  new Cable('a').connect(server.getPort('eth0')!, client.getPort('eth0')!);
  server.getPorts()[0].configureIP(new IPAddress(SERVER_IP), new SubnetMask('255.255.255.0'));
  client.getPorts()[0].configureIP(new IPAddress(CLIENT_IP), new SubnetMask('255.255.255.0'));
  getOracleDatabase(server.id);
  return { server, client };
}

function script(lines: string[]): string {
  return ['SET LINESIZE 200 PAGESIZE 100 FEEDBACK OFF HEADING OFF', ...lines, 'EXIT'].join('\n');
}

async function run(host: LinuxServer, credentials: string, lines: string[]): Promise<string[]> {
  const out = String(await host.executeCommand(`sqlplus -s ${credentials} <<'EOF'\n${script(lines)}\nEOF`));
  return out.split('\n').map(line => line.trim()).filter(line => line !== '');
}

async function withUser(server: LinuxServer): Promise<void> {
  await run(server, '/ as sysdba', ['CREATE USER zzc IDENTIFIED BY "Zz_pass1";', 'GRANT CREATE SESSION, SELECT ANY DICTIONARY TO zzc;']);
}

const MODULE = "SELECT module || '|' || program || '|' || sys_context('USERENV','MODULE') FROM v$session WHERE sid = sys_context('USERENV','SID');";
const GROUP = (label: string) => `SELECT '${label} ' || resource_consumer_group FROM v$session WHERE sid = sys_context('USERENV','SID');`;

async function withMappings(server: LinuxServer, mappings: string[]): Promise<void> {
  const exec = (call: string): string => `EXEC DBMS_RESOURCE_MANAGER.${call};`;
  await run(server, '/ as sysdba', [
    exec('CREATE_PENDING_AREA'),
    exec("CREATE_CONSUMER_GROUP('ZZ_SQLPLUS_GRP','zz')"), exec("CREATE_CONSUMER_GROUP('ZZ_ACTION_GRP','zz')"),
    exec("CREATE_PLAN('ZZ_PLAN','zz')"),
    exec("CREATE_PLAN_DIRECTIVE(plan=>'ZZ_PLAN', group_or_subplan=>'ZZ_SQLPLUS_GRP', comment=>'zz', mgmt_p1=>40)"),
    exec("CREATE_PLAN_DIRECTIVE(plan=>'ZZ_PLAN', group_or_subplan=>'ZZ_ACTION_GRP', comment=>'zz', mgmt_p1=>10)"),
    exec("CREATE_PLAN_DIRECTIVE(plan=>'ZZ_PLAN', group_or_subplan=>'OTHER_GROUPS', comment=>'zz', mgmt_p1=>50)"),
    ...mappings.map(mapping => exec(`SET_CONSUMER_GROUP_MAPPING(${mapping})`)),
    exec('SUBMIT_PENDING_AREA'),
    "ALTER SYSTEM SET resource_manager_plan = 'ZZ_PLAN' SCOPE = MEMORY;",
  ]);
}

beforeEach(() => {
  resetCounters();
  MACAddress.resetCounter();
  resetDeviceCounters();
  Logger.reset();
  EquipmentRegistry.resetInstance();
});

describe('MODULE of a SQL*Plus session, as on 19c', () => {
  it('WITNESS: SYS AS SYSDBA over bequeath keeps the program name as module', async () => {
    const { server } = buildLab();
    const [line] = await run(server, '/ as sysdba', [MODULE]);
    const [module, program, context] = line.split('|');
    expect(module).toMatch(/^sqlplus@srv-oracle \(TNS V1-V3\)$/);
    expect([program, context]).toEqual([module, module]);
  });

  it('an ordinary user over bequeath gets SQL*Plus, the program stays sqlplus@host', async () => {
    const { server } = buildLab();
    await withUser(server);
    expect(await run(server, 'zzc/Zz_pass1', [MODULE])).toEqual(['SQL*Plus|sqlplus@srv-oracle (TNS V1-V3)|SQL*Plus']);
  });

  it('an ordinary user over TCP gets SQL*Plus', async () => {
    const { server, client } = buildLab();
    await withUser(server);
    const [line] = await run(client, `zzc/Zz_pass1@${SERVER_IP}:1521/ORCL`, [MODULE]);
    expect(line.split('|')[0]).toBe('SQL*Plus');
    expect(line.split('|')[2]).toBe('SQL*Plus');
  });

  it('SYSDBA over TCP keeps the program name', async () => {
    const { server, client } = buildLab();
    const [line] = await run(client, `sys/oracle@${SERVER_IP}:1521/ORCL as sysdba`, [MODULE]);
    expect(line.split('|')[0]).toMatch(/^sqlplus@client \(TNS V1-V3\)$/);
  });
});

describe('the consumer group mapping reads the live module', () => {
  it('MODULE_NAME SQL*Plus maps the session at logon', async () => {
    const { server } = buildLab();
    await withUser(server);
    await withMappings(server, ["'MODULE_NAME','SQL*Plus','ZZ_SQLPLUS_GRP'"]);
    expect(await run(server, 'zzc/Zz_pass1', [GROUP('login')])).toEqual(['login ZZ_SQLPLUS_GRP']);
  });

  it('changing the module moves the session out of the group at once', async () => {
    const { server } = buildLab();
    await withUser(server);
    await withMappings(server, ["'MODULE_NAME','SQL*Plus','ZZ_SQLPLUS_GRP'"]);
    expect(await run(server, 'zzc/Zz_pass1', [
      "EXEC DBMS_APPLICATION_INFO.SET_MODULE('other', NULL)",
      GROUP('other'),
    ])).toEqual(['other OTHER_GROUPS']);
  });

  it('MODULE_NAME_ACTION takes the session when SET_MODULE names module and action, and lets it go on SET_ACTION', async () => {
    const { server } = buildLab();
    await withUser(server);
    await withMappings(server, ["'MODULE_NAME','SQL*Plus','ZZ_SQLPLUS_GRP'", "'MODULE_NAME_ACTION','app.batch','ZZ_ACTION_GRP'"]);
    expect(await run(server, 'zzc/Zz_pass1', [
      "EXEC DBMS_APPLICATION_INFO.SET_MODULE('app', 'batch')",
      GROUP('modact'),
      "EXEC DBMS_APPLICATION_INFO.SET_ACTION('other')",
      GROUP('action'),
    ])).toEqual(['modact ZZ_ACTION_GRP', 'action OTHER_GROUPS']);
  });
});
