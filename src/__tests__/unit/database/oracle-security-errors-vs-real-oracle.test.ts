/**
 * Security statements against Oracle Database Free 23.26.4 (docker): the marker under a failing user / role / tablespace statement points at the name Oracle complains about (ORA-01917 / 01918 / 01919 /
 * 01920 / 01921 quote it in the message; the simulator put the marker in column 0), `CREATE TABLESPACE;` is ORA-02216 (it was ORA-00900 with the parser wording), and DBA_TS_QUOTAS lists TABLESPACE_NAME before
 * USERNAME with plain NUMBER columns, as Oracle does (it left the known-different view list). ORA-00959 keeps its marker in column 0, as measured.
 * Discrimination (git stash -- src/database): 9 of 10 cases fail before; the witness (a valid CREATE USER) passes either way.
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
const marker = async (...statements: string[]): Promise<{ column: number; text: string }> => {
  const text = await sql(...statements);
  const lines = text.split('\n');
  const at = lines.findIndex(line => /^ *\*$/.test(line));
  return { column: at < 0 ? -1 : lines[at].length - 1, text };
};

describe('markers of user / role / tablespace errors', () => {
  it('witness: a valid CREATE USER has no marker', async () => { expect((await marker('CREATE USER zsec IDENTIFIED BY "Pw_12345";')).column).toBe(-1); });
  it.each([
    [['CREATE USER zsec IDENTIFIED BY "Pw_12345";', 'CREATE USER zsec IDENTIFIED BY x;'], 12, "ORA-01920: user name 'ZSEC' conflicts with another user or role name"],
    [['DROP ROLE zsecr;'], 10, "ORA-01919: role 'ZSECR' does not exist"],
    [['GRANT nosuchpriv TO sys;'], 6, "ORA-01919: role 'NOSUCHPRIV' does not exist"],
    [['GRANT CREATE SESSION TO nosuchuser;'], 24, "ORA-01917: user or role 'NOSUCHUSER' does not exist"],
    [['DROP USER nosuchuser;'], 10, "ORA-01918: user 'NOSUCHUSER' does not exist"],
    [['ALTER USER nosuchuser IDENTIFIED BY x;'], 11, "ORA-01918: user 'NOSUCHUSER' does not exist"],
    [['CREATE USER zsec2 IDENTIFIED BY "Pw_12345";', 'CREATE ROLE zsec2;'], 12, "ORA-01921: role name 'ZSEC2' conflicts with another user or role name"],
  ])('%j points at column %i', async (statements, column, message) => {
    const result = await marker(...statements);
    expect(result.column).toBe(column);
    expect(result.text.toLowerCase()).toContain(message.toLowerCase());
  });
  it('CREATE TABLESPACE without a name is ORA-02216', async () => {
    const result = await marker('CREATE TABLESPACE;');
    expect(result.column).toBe(16);
    expect(result.text).toContain('ORA-02216: tablespace name expected');
  });
});

describe('DBA_TS_QUOTAS', () => {
  it('lists TABLESPACE_NAME before USERNAME', async () => {
    const text = await sql('CREATE USER zsq IDENTIFIED BY "Pw_12345" QUOTA 10M ON users;', 'SET LINESIZE 200', "SELECT * FROM dba_ts_quotas WHERE username = 'ZSQ';");
    expect(text.replace(/\s+/g, ' ')).toMatch(/TABLESPACE_NAME USERNAME BYTES MAX_BYTES BLOCKS/);
  });
});
