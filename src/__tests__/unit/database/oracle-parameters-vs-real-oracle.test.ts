/**
 * ALTER SYSTEM / ALTER SESSION SET and their read-back against Oracle Database Free 23.26.4 (docker): ALTER SYSTEM SET open_cursors='abc' printed "System altered." (ORA-02017 now; the LRM-00104 line of 23.26 is absent from a real 19.3, which decides), the marker of
 * ORA-02065 / ORA-02095 sits under the parameter name, ALTER SESSION SET with an unknown parameter was accepted (ORA-02248, marker under the name), optimizer_mode=bogus too (ORA-00096 printed as an
 * "ERROR:" block, no echo), and SHOW PARAMETER / V$PARAMETER ignored the session value set by ALTER SESSION SET NLS_DATE_FORMAT. Error messages longer than LINESIZE are wrapped at word boundaries
 * (ORA-00096 lists eight values; ORA-02291 and ORA-00001 wrap at 80), as SQL*Plus does.
 * Discrimination (git stash -- src/database): 6 of 7 cases fail before; the witness (a valid ALTER SYSTEM SET) passes either way.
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

describe('ALTER SYSTEM SET', () => {
  it('witness: a valid integer is accepted', async () => { expect(await sql('ALTER SYSTEM SET open_cursors=400 SCOPE=BOTH;')).toContain('System altered.'); });
  it('a non-numeric value for an integer parameter is ORA-02017 alone, as on a real 19.3', async () => {
    const text = await sql("ALTER SYSTEM SET open_cursors='abc';");
    expect(text).toContain('ORA-02017: integer value required');
    expect(text).not.toContain('LRM-');
    expect(text).not.toContain('System altered.');
  });
  it('the marker of ORA-02065 sits under the parameter name', async () => {
    const lines = (await sql('ALTER SYSTEM SET nosuchparam=1;')).split('\n');
    const marker = lines.findIndex(line => /^ *\*$/.test(line));
    expect(lines[marker].length - 1).toBe(17);
    expect(lines.join('\n')).toContain('ORA-02065: illegal option for ALTER SYSTEM');
  });
});

describe('ALTER SESSION SET', () => {
  it('an unknown parameter is ORA-02248 with the marker under its name', async () => {
    const lines = (await sql('ALTER SESSION SET nosuch=1;')).split('\n');
    const marker = lines.findIndex(line => /^ *\*$/.test(line));
    expect(lines[marker].length - 1).toBe(18);
    expect(lines.join('\n')).toContain('ORA-02248: invalid option for ALTER SESSION');
  });
  it('optimizer_mode=bogus is ORA-00096, wrapped at LINESIZE, as an ERROR: block', async () => {
    const text = await sql('ALTER SESSION SET optimizer_mode=bogus;');
    expect(text).toContain('ERROR:\nORA-00096: invalid value BOGUS for parameter optimizer_mode, must be from among');
    expect(text.split('\n').filter(line => /^(ORA-00096|first_rows|choose)/.test(line)).every(line => line.length <= 80)).toBe(true);
    expect(flat(text)).toContain('first_rows_1000, first_rows_100, first_rows_10, first_rows_1, first_rows, all_rows, choose, rule');
  });
  it('SHOW PARAMETER and V$PARAMETER read the session NLS_DATE_FORMAT', async () => {
    const text = await sql("ALTER SESSION SET nls_date_format='YYYY-MM-DD';", 'SHOW PARAMETER nls_date_format', "SELECT value FROM v$parameter WHERE name = 'nls_date_format';");
    expect(flat(text)).toContain('nls_date_format string YYYY-MM-DD');
    expect(flat(text)).toContain('VALUE ');
    expect(text.match(/YYYY-MM-DD/g)?.length).toBeGreaterThanOrEqual(2);
  });
});

describe('long error messages', () => {
  it('wrap at 80 columns on a word boundary', async () => {
    const text = await sql('CREATE TABLE zwp (a NUMBER PRIMARY KEY);', 'CREATE TABLE zwc (b NUMBER REFERENCES zwp(a));', 'INSERT INTO zwc VALUES (99);');
    const message = text.split('\n').filter(line => line.startsWith('ORA-02291') || line === 'found');
    expect(message[0].length).toBeLessThanOrEqual(80);
    expect(message[1]).toBe('found');
  });
});
