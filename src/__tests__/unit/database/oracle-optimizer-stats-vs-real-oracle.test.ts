/**
 * DBMS_STATS against Oracle Database Free 23.26.4 (docker): GATHER_TABLE_STATS(user, 'T') did nothing because the argument `user` was passed as the text "user" (package arguments that are function calls or
 * USER are evaluated now), METHOD_OPT was accepted and ignored (a criterion stored and not evaluated): `for columns grp size 254` and `for all columns size 254` give a FREQUENCY histogram (one bucket per
 * distinct value, ENDPOINT_NUMBER cumulative, density 1/(2 x rows)) read back through USER_TAB_COL_STATISTICS and USER_TAB_HISTOGRAMS, whose ENDPOINT_VALUE is a NUMBER (the value, the Julian day of a
 * DATE, the 15-byte big-endian encoding of a string rounded to 15 digits) with ENDPOINT_ACTUAL_VALUE for numbers and strings only and none on the two min/max rows of a column without histogram;
 * DBMS_STATS.GET_PREFS answers the 15 defaults measured (ORA-20001 for an unknown name). Numbers wider than 1e21 and long fractions render like Oracle at a wide NUMWIDTH (the density printed .055555555555555594).
 * Not closed (TODO.md): HYBRID / TOP-FREQUENCY histograms are approximated (buckets, no endpoint repeat counts), SET_GLOBAL_PREFS / SET_TABLE_PREFS are not modelled, BLOCKS of a table (4 here, 7 in the simulator).
 * Discrimination (git stash -- src/database): 10 of 11 cases fail before; the witness (GATHER_TABLE_STATS with a literal owner) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';

let server: LinuxServer;

beforeEach(() => {
  __setSuperuserIsOsdba(true);
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'ORA');
});

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\s+/g, ' ');
const TABLE = ['CREATE TABLE zhs (n NUMBER, s VARCHAR2(10), d DATE);', "INSERT INTO zhs SELECT MOD(LEVEL, 3), 'ab' || MOD(LEVEL, 3), DATE '2024-01-01' + MOD(LEVEL, 3) FROM dual CONNECT BY LEVEL <= 9;", 'SET LINESIZE 200 NUMWIDTH 40', 'COLUMN column_name FORMAT a3', 'COLUMN endpoint_actual_value FORMAT a6'];
const HISTOGRAM = "SELECT column_name, endpoint_number, endpoint_value, endpoint_actual_value FROM user_tab_histograms WHERE table_name = 'ZHS' ORDER BY 1, 2;";

describe('GATHER_TABLE_STATS arguments', () => {
  it('witness: a literal owner gathers', async () => {
    expect(flat(await sql(...TABLE, "EXEC dbms_stats.gather_table_stats('SYS', 'ZHS');", "SELECT num_rows FROM user_tables WHERE table_name = 'ZHS';"))).toContain('NUM_ROWS ---------------------------------------- 9');
  });
  it('USER as the owner gathers too', async () => {
    expect(flat(await sql(...TABLE, "EXEC dbms_stats.gather_table_stats(user, 'ZHS');", "SELECT num_rows FROM user_tables WHERE table_name = 'ZHS';"))).toContain('NUM_ROWS ---------------------------------------- 9');
  });
});

describe('METHOD_OPT histograms', () => {
  it('SIZE 254 on all columns gives FREQUENCY, three buckets and density 1/(2 x rows)', async () => {
    const text = flat(await sql(...TABLE, "EXEC dbms_stats.gather_table_stats(user, 'ZHS', method_opt => 'for all columns size 254');", "SELECT column_name, histogram, num_buckets, density FROM user_tab_col_statistics WHERE table_name = 'ZHS' ORDER BY 1;"));
    expect(text).toContain('D FREQUENCY 3 .0555555555555556 N FREQUENCY 3 .0555555555555556 S FREQUENCY 3 .0555555555555556');
  });
  it('the endpoints are cumulative counts with numeric, Julian and encoded values', async () => {
    const text = flat(await sql(...TABLE, "EXEC dbms_stats.gather_table_stats(user, 'ZHS', method_opt => 'for all columns size 254');", HISTOGRAM));
    expect(text).toContain('D 3 2460311 D 6 2460312 D 9 2460313');
    expect(text).toContain('N 3 0 0 N 6 1 1 N 9 2 2');
    expect(text).toContain('S 3 505644274370837000000000000000000000 ab0 S 6 505644353598999000000000000000000000 ab1 S 9 505644432827162000000000000000000000 ab2');
  });
  it('for columns n size 254 touches only the named column', async () => {
    const text = flat(await sql(...TABLE, "EXEC dbms_stats.gather_table_stats(user, 'ZHS', method_opt => 'for columns n size 254');", "SELECT column_name, histogram FROM user_tab_col_statistics WHERE table_name = 'ZHS' ORDER BY 1;"));
    expect(text).toContain('D NONE N FREQUENCY S NONE');
  });
  it('a default gather keeps NONE and two min/max rows without an actual value', async () => {
    const text = flat(await sql(...TABLE, "EXEC dbms_stats.gather_table_stats(user, 'ZHS');", HISTOGRAM));
    expect(text).toContain('N 0 0 N 1 2 S 0 505644274370837000000000000000000000 S 1 505644432827162000000000000000000000');
  });
});

describe('DBMS_STATS.GET_PREFS', () => {
  it.each([['METHOD_OPT', 'FOR ALL COLUMNS SIZE AUTO'], ['ESTIMATE_PERCENT', 'DBMS_STATS.AUTO_SAMPLE_SIZE'], ['STALE_PERCENT', '10'], ['PUBLISH', 'TRUE']])('%s is %s', async (name, value) => {
    expect(await sql(`SELECT dbms_stats.get_prefs('${name}') AS p FROM dual;`)).toContain(value);
  });
  it('an unknown name is ORA-20001', async () => {
    expect(await sql("SELECT dbms_stats.get_prefs('BOGUS') FROM dual;")).toContain('ORA-20001: Invalid input values for pname');
  });
});
