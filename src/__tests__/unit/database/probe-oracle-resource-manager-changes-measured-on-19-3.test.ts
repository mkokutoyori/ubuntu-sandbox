/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-resource-manager holds what was typed at SQL*Plus and what the real server answered.
 * DBMS_RESOURCE_MANAGER: UPDATE_PLAN, UPDATE_CONSUMER_GROUP, UPDATE_PLAN_DIRECTIVE, DELETE_PLAN_CASCADE, CREATE_SIMPLE_PLAN, SET_INITIAL_CONSUMER_GROUP, SWITCH_CONSUMER_GROUP_FOR_SESS,
 * SWITCH_CONSUMER_GROUP_FOR_USER, SWITCH_PLAN, the range of every directive; DBMS_RESOURCE_MANAGER_PRIVS; DBMS_SESSION.SWITCH_CURRENT_CONSUMER_GROUP; the OUT parameters of
 * DBMS_APPLICATION_INFO; the privileges and roles of the accounts Oracle supplies.
 *
 * Discriminated with `git stash` on src/database: 13 of 14 cases fail before. The one that passes either way is the WITNESS (a plan built by the routines that already existed).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-resource-manager');

let server: LinuxServer;

const sqlplusOn = async (machine: LinuxServer, script: string): Promise<string[]> =>
  String(await machine.executeCommand(`su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\n${script}\nEOF`)).split('\n');
const captured = (name: string): string => readFileSync(join(CAPTURES, name), 'utf8');
const comparable = (lines: readonly string[]): string[] =>
  lines.map(line => line.replace(/\s+/g, ' ').trim()).filter(line => line !== '' && !/^-[- ]*$/.test(line));

beforeEach(() => {
  restoreProductionDefaults();
  server = new LinuxServer('linux-server', 'ORA', 0, 0);
});

describe('Resource Manager', () => {
  it.each([
    'changes', 'simple-plans-and-cascade', 'simple-plan-shares-and-grants', 'directive-ranges', 'directive-words', 'mappings-of-deleted-groups', 'no-pending-area',
    'switching-and-privileges', 'group-of-a-session', 'switch-rules-and-application-info', 'without-privilege', 'supplied-accounts',
  ])('%s.sql gets the lines of the real 19.3', async (name) => {
    expect(comparable(await sqlplusOn(server, `set pages 100 lines 160\n${captured(`${name}.sql`)}`))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });

  it('WITNESS: a plan built step by step in a pending area is submitted', async () => {
    const lines = await sqlplusOn(server, `execute dbms_resource_manager.create_pending_area
execute dbms_resource_manager.create_plan('PJOUR', 'Jour')
execute dbms_resource_manager.create_plan_directive('PJOUR', 'OTHER_GROUPS', 'Tous', mgmt_p1 => 100)
execute dbms_resource_manager.submit_pending_area
set heading off feedback off
select num_plan_directives from dba_rsrc_plans where plan = 'PJOUR' and status is null;`);
    expect(comparable(lines).at(-1)).toBe('1');
  });

  it('an exported topology keeps the switch privileges and the initial group', async () => {
    await sqlplusOn(server, `create user zcu identified by "Zcu_12345";
execute dbms_resource_manager_privs.grant_switch_consumer_group('ZCU', 'BATCH_GROUP', true)
execute dbms_resource_manager.set_initial_consumer_group('ZCU', 'BATCH_GROUP')`);
    const saved = JSON.parse(JSON.stringify(exportTopology('lab', new Map([[server.getId(), server]]), [])));
    const restored = [...(await importTopology(saved)).deviceInstances.values()][0] as LinuxServer;
    const reading = "set heading off feedback off\nselect granted_group || ' ' || grant_option || ' ' || initial_group from dba_rsrc_consumer_group_privs where grantee = 'ZCU';";
    expect(comparable(await sqlplusOn(restored, reading))).toEqual(['BATCH_GROUP YES YES']);
  });
});
