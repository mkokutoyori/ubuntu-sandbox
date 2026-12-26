/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-stats-preferences holds what was typed at SQL*Plus and what the real server answered.
 * privileges: every DBMS_STATS routine for SYS, a user without privileges and a user holding ANALYZE ANY; table-preferences, preference-values, refused-values: SET_/DELETE_/GET_PREFS,
 * their texts, their ORA-06512 lines and their effect (STALE_PERCENT on STALE_STATS, METHOD_OPT on histograms, CASCADE on index statistics); schemas: the _SCHEMA_ routines and column statistics;
 * renamed-and-recycled: statistics and preferences follow a renamed, a dropped and a flashed back table. The name generated for a recycled object is not compared.
 *
 * Discriminated with `git stash` on src/database: 7 of 8 cases fail before. The one that passes either way is the WITNESS (STALE_STATS with the default of 10 percent).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-stats-preferences');

const GATHERED = `create user zcu identified by "Zcu_12345" quota unlimited on users;
create table zcu.t (a number);
insert into zcu.t select rownum from dual connect by level <= 100;
execute dbms_stats.gather_table_stats('ZCU', 'T')
insert into zcu.t select rownum from dual connect by level <= 15;
commit;`;

let server: LinuxServer;

const sqlplusOn = async (machine: LinuxServer, script: string): Promise<string[]> =>
  String(await machine.executeCommand(`su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\n${script}\nEOF`)).split('\n');
const captured = (name: string): string => readFileSync(join(CAPTURES, name), 'utf8');
const comparable = (lines: readonly string[]): string[] =>
  lines.map(line => line.replace(/BIN\$\S+/g, 'BIN$#').replace(/\d\d-[A-Z]{3}-\d\d/g, 'DD-MON-YY').replace(/\s+/g, ' ').trim()).filter(line => line !== '' && !/^-[- ]*$/.test(line));

beforeEach(() => {
  restoreProductionDefaults();
  server = new LinuxServer('linux-server', 'ORA', 0, 0);
});

describe('DBMS_STATS preferences and privileges', () => {
  it.each(['privileges', 'table-preferences', 'preference-values', 'refused-values', 'schemas', 'renamed-and-recycled'])('%s.sql gets the lines of the real 19.3', async (name) => {
    expect(comparable(await sqlplusOn(server, captured(`${name}.sql`)))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });

  it('an exported topology keeps the preferences of the database and of its tables', async () => {
    await sqlplusOn(server, `${GATHERED}\nexecute dbms_stats.set_table_prefs('ZCU', 'T', 'STALE_PERCENT', '50')\nexecute dbms_stats.set_global_prefs('DEGREE', '6')`);
    const saved = JSON.parse(JSON.stringify(exportTopology('lab', new Map([[server.getId(), server]]), [])));
    const restored = [...(await importTopology(saved)).deviceInstances.values()][0] as LinuxServer;
    const reading = "set heading off feedback off\nselect dbms_stats.get_prefs('STALE_PERCENT', 'ZCU', 'T') from dual;\nselect dbms_stats.get_prefs('DEGREE') from dual;";
    expect(comparable(await sqlplusOn(restored, reading))).toEqual(['50', '6']);
  });

  it('WITNESS: 15 rows more than 100 make the statistics stale at the default of 10 percent', async () => {
    const lines = await sqlplusOn(server, `${GATHERED}\nset heading off feedback off\nselect stale_stats from dba_tab_statistics where owner = 'ZCU';`);
    expect(comparable(lines).at(-1)).toBe('YES');
  });
});
