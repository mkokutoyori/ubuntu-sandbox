/**
 * SQL*Plus BREAK, COMPUTE and CLEAR against Oracle Database Free 23.26.4 (docker): BREAK ON column|REPORT|ROW [SKIP n|PAGE] [DUPLICATES|NODUPLICATES] hides repeated values (hierarchically), prints SKIP blank lines after each group
 * and starts a new page for SKIP PAGE; COMPUTE function [LABEL 'x'] OF col ON break prints, at the end of each group, a line of asterisks under the break column and dashes under the computed columns, then one line per function
 * (avg, count, minimum, maximum, number, sum, std, variance - sample statistics, nulls ignored except NUMBER) labelled in the break column; BREAK and COMPUTE list their definitions (SP2-0015, SP2-0080) and refuse bad input
 * (SP2-0016/0017/0088/0092/0158/0590); CLEAR BREAKS|COMPUTES|COLUMNS empties them. Before, every one of these answered SP2-0734.
 * Not closed (TODO.md): TTITLE/BTITLE, the page layout they imply, and the blank line real SQL*Plus prints after each feedback message.
 * Discrimination (git stash -- src/database): 7 of 8 cases fail before; the witness (an ordinary query) passes either way.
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
const trimmed = (text: string) => text.split('\n').map(line => line.trimEnd()).join('\n');
const LAB = [
  'CREATE TABLE rp (dept NUMBER, nm VARCHAR2(10), sal NUMBER(8,2));',
  "INSERT INTO rp VALUES (10,'King',5000);", "INSERT INTO rp VALUES (10,'Blake',3000);", "INSERT INTO rp VALUES (20,'Clark',2500);",
  "INSERT INTO rp VALUES (20,'Adams',1500);", 'INSERT INTO rp VALUES (30,\'Ford\',NULL);',
  'SET PAGESIZE 50 LINESIZE 50 FEEDBACK OFF',
];
const QUERY = 'SELECT dept, nm, sal FROM rp ORDER BY dept, nm;';
const HEADER = '      DEPT NM                SAL\n---------- ---------- ----------\n';

describe('BREAK', () => {
  it('witness: an ordinary query', async () => {
    expect(trimmed(await sql(...LAB, QUERY))).toContain(`${HEADER}        10 Blake            3000\n        10 King             5000`);
  });
  it('ON column hides the repeated value; SKIP n prints n blank lines after the group', async () => {
    const out = trimmed(await sql(...LAB, 'BREAK ON dept SKIP 1', QUERY));
    expect(out).toContain(`${HEADER}        10 Blake            3000\n           King             5000\n\n        20 Adams            1500\n           Clark            2500\n\n        30 Ford\n`);
  });
  it('DUPLICATES shows every value; SKIP PAGE repeats the heading', async () => {
    expect(trimmed(await sql(...LAB, 'BREAK ON dept DUPLICATES', QUERY))).toContain('        10 King             5000\n        20 Adams');
    expect(trimmed(await sql(...LAB, 'BREAK ON dept SKIP PAGE', QUERY))).toContain(`King             5000\n\n${HEADER}        20 Adams`);
  });
  it('ON ROW SKIP 1 separates every row', async () => {
    expect(trimmed(await sql(...LAB, 'BREAK ON ROW SKIP 1', 'SELECT dept, nm FROM rp ORDER BY dept, nm;'))).toContain('        10 Blake\n\n        10 King\n\n');
  });
  it('lists the definitions and refuses bad input', async () => {
    const out = await sql('BREAK', 'COMPUTE', 'BREAK ON dept SKIP 1 ON report', 'BREAK', 'BREAK bogus', 'BREAK ON dept SKIP x', 'BREAK ON');
    expect(out).toContain('SP2-0015: no break(s) defined');
    expect(out).toContain('SP2-0080: no COMPUTES currently defined');
    expect(trimmed(out)).toContain('break on report nodup\n          on dept skip 1 nodup\n');
    expect(out).toContain('SP2-0016: break specification must start with ON/BY or ACROSS keyword');
    expect(out).toContain('SP2-0158: unknown BREAK option "x"');
    expect(out).toContain('SP2-0017: missing column name after on keyword');
  });
});

describe('COMPUTE', () => {
  it('a group total: asterisks under the break column, dashes under the computed one, the label in the break column', async () => {
    const out = trimmed(await sql(...LAB, 'BREAK ON dept SKIP 1', 'COMPUTE SUM OF sal ON dept', QUERY));
    expect(out).toContain('           King             5000\n**********            ----------\nsum                         8000\n\n        20 Adams');
    expect(out).toContain('        30 Ford\n**********            ----------\nsum\n');
  });
  it('several functions come out in the engine order with the sample statistics, a report total follows', async () => {
    const out = trimmed(await sql(...LAB, 'BREAK ON report', "COMPUTE SUM LABEL 'Grand' COUNT STD VAR NUM MIN MAX AVG OF sal ON report", QUERY));
    expect(out).toContain('           ----------\navg                         3000\ncount                          4\nminimum                     1500\nmaximum                     5000\nnumber                         5\nGrand                      12000\nstd                   1471.96014\nvariance              2166666.67');
  });
  it('lists, redefines and refuses', async () => {
    const out = await sql('COMPUTE SUM OF sal ON dept', 'COMPUTE AVG OF sal ON dept', 'COMPUTE', 'COMPUTE SUM OF', 'COMPUTE SUM OF sal', 'COMPUTE foo OF sal ON dept', 'COMPUTE LABEL x OF sal ON dept', 'COMPUTE SUM SUM OF sal ON dept', 'CLEAR COMPUTES', 'COMPUTE');
    expect(out).toContain("COMPUTE avg LABEL 'avg' OF sal ON dept");
    expect(out).not.toContain("COMPUTE sum LABEL 'sum' OF sal ON dept\n");
    expect(out).toContain('SP2-0088: missing ON keyword');
    expect(out).toContain('SP2-0158: unknown COMPUTE option "foo"');
    expect(out).toContain('SP2-0590: A COMPUTE function must appear before each LABEL keyword');
    expect(out).toContain('SP2-0083: warning: COMPUTE option sum specified 2 times');
    expect(out).toContain('SP2-0080: no COMPUTES currently defined');
  });
});
