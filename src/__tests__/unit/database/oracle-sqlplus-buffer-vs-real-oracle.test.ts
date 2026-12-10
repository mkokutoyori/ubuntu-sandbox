/**
 * The SQL*Plus buffer commands and ACCEPT against Oracle Database Free 23.26.4 (docker): LIST takes a range (`l 2 3`, `l 1 last`, `l * `) and marks the last listed line current; a bare number selects that line (`1` prints `  1* ...`);
 * RUN lists the statement then runs it; CLEAR BUFFER empties it, after which LIST answers SP2-0223, RUN and `/` SP2-0103, CHANGE SP2-0024 and DEL SP2-0026; ACCEPT var [NUMBER] [DEFAULT x] [PROMPT 'text'] reads the next line of the
 * input as the value (the default when it is empty, padded to NUMWIDTH for NUMBER), prints its prompt without a line break so that the next output continues the line, and defines the variable.
 * Not closed (TODO.md): the ORA-03048 wording of `select ... from dual and 5=5`, the ACCEPT FORMAT / HIDE / DATE checks (SP2-0425), the `Wrote file` / `Created file` choice on the host file system of the container.
 * Discrimination (git stash -- src/database): 6 of 7 cases fail before; the witness (a plain LIST) passes either way.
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
const lines = (text: string) => text.split('\n').map(line => line.trimEnd());
const STATEMENT = ['SELECT 1 a', 'FROM dual', 'WHERE 1 = 1;'];

describe('the SQL buffer', () => {
  it('witness: LIST shows every line, the last one current', async () => {
    expect(lines(await sql(...STATEMENT, 'LIST'))).toEqual(expect.arrayContaining(['  1  SELECT 1 a', '  2  FROM dual', '  3* WHERE 1 = 1']));
  });
  it('LIST with a range', async () => {
    const out = lines(await sql(...STATEMENT, 'l 2 3', 'l 1 last', 'l *'));
    expect(out).toEqual(expect.arrayContaining(['  2  FROM dual']));
    expect(out.filter(line => line === '  3* WHERE 1 = 1')).toHaveLength(3);
  });
  it('a bare number selects a line', async () => {
    expect(lines(await sql(...STATEMENT, '1'))).toContain('  1* SELECT 1 a');
  });
  it('RUN lists the statement then runs it', async () => {
    const out = lines(await sql(...STATEMENT, 'RUN'));
    expect(out).toEqual(expect.arrayContaining(['  1  SELECT 1 a', '  3* WHERE 1 = 1']));
    expect(out.filter(line => line.trim() === '1' || line.trim() === 'A')).toHaveLength(4);
  });
  it('CLEAR BUFFER, then LIST, RUN, /, CHANGE and DEL', async () => {
    const out = await sql(...STATEMENT, 'CLEAR BUFFER', 'LIST', 'RUN', '/', 'c/a/b/', 'del 9');
    expect(out).toContain('SP2-0223: No lines in SQL buffer.');
    expect(out.match(/SP2-0103: Nothing in SQL buffer to run\./g)).toHaveLength(2);
    expect(out).toContain('SP2-0024: Nothing to change.');
    expect(out).toContain('SP2-0026: No lines to delete.');
  });
});

describe('ACCEPT', () => {
  it('reads the next line, the default when it is empty, and prints its prompt without a line break', async () => {
    const out = lines(await sql("ACCEPT v PROMPT 'v: ' DEFAULT 7", '12', 'DEFINE v', "ACCEPT w PROMPT 'w: ' DEFAULT 7", '', 'DEFINE w'));
    expect(out).toContain('v: DEFINE V               = "12" (CHAR)');
    expect(out).toContain('w: DEFINE W               = "7" (CHAR)');
  });
  it('NUMBER pads the value to NUMWIDTH', async () => {
    const out = await sql("ACCEPT x NUMBER PROMPT 'x? '", '5', "SELECT '&x' FROM dual;");
    expect(out).toContain("new   1: SELECT '         5' FROM dual");
  });
});
