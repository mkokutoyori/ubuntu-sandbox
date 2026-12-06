/**
 * DDL objects against Oracle Database Free 23.26.4 (docker): VARCHAR2(5 CHAR) / CHAR(3 CHAR) were refused with ORA-00907 (a length unit now parses; DATA_LENGTH is 4 bytes per character, CHAR_USED 'C',
 * CHAR_COL_DECL_LENGTH the byte length, DESCRIBE prints VARCHAR2(5 CHAR)); COMMENT ON COLUMN t.c lost its text (t.c was read as schema.table, so USER_COL_COMMENTS stayed empty); a view over `select 1 a` typed
 * the column VARCHAR2(4000) (a numeric literal is a NUMBER); ORA-02289 marker sits under the sequence name of `seq.nextval` or `drop sequence seq` and ALTER SEQUENCE does not word the missing name;
 * ALTER SEQUENCE ... INCREMENT BY flushes the cache so LAST_NUMBER is the current value plus the new increment; DESCRIBE spans LINESIZE (dashes of Name and Type = LINESIZE - 11 split 60/40).
 * Not closed (TODO.md): the text of a CHECK constraint is serialised (a > 0) where Oracle keeps what was typed (a>0).
 * Discrimination (git stash -- src/database): 9 of 9 cases fail before (the witness, an unsized CHAR column keeping CHAR_USED B, shares the lab whose CREATE TABLE was refused, so it proves the lab and falls with it).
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

describe('character length semantics', () => {
  const TABLE = 'CREATE TABLE zc (a NUMBER, b VARCHAR2(5 CHAR), c CHAR(3 CHAR), d VARCHAR2(5 BYTE), e CHAR(2));';
  it('witness: a byte column keeps CHAR_USED B', async () => {
    expect(flat(await sql(TABLE, "SELECT column_name, char_used FROM user_tab_columns WHERE table_name = 'ZC' AND column_name = 'E';"))).toContain('E B');
  });
  it('DATA_LENGTH, CHAR_USED and CHAR_COL_DECL_LENGTH', async () => {
    const out = flat(await sql(TABLE, 'SET LINESIZE 200', "SELECT column_name, data_length, char_length, char_used, char_col_decl_length FROM user_tab_columns WHERE table_name = 'ZC' ORDER BY column_id;"));
    expect(out).toContain('B 20 5 C 20');
    expect(out).toContain('C 12 3 C 12');
    expect(out).toContain('D 5 5 B 5');
  });
  it('DESCRIBE prints the unit', async () => {
    const out = flat(await sql(TABLE, 'DESC zc'));
    expect(out).toContain('B VARCHAR2(5 CHAR)');
    expect(out).toContain('C CHAR(3 CHAR)');
    expect(out).toContain('D VARCHAR2(5)');
  });
});

describe('other DDL objects', () => {
  it('COMMENT ON COLUMN table.column is read back', async () => {
    expect(flat(await sql('CREATE TABLE zk (a NUMBER);', "COMMENT ON COLUMN zk.a IS 'col a';", "SELECT comments FROM user_col_comments WHERE table_name = 'ZK';"))).toContain('col a');
  });
  it('a numeric literal in a view is a NUMBER', async () => {
    expect(flat(await sql("CREATE VIEW zw AS SELECT 1 a, 'x' b FROM dual;", 'DESC zw'))).toContain('A NUMBER B CHAR(1)');
  });
  it('ORA-02289 marks the sequence name of nextval', async () => {
    const out = await sql('select zs.nextval from dual;');
    expect(out).toContain('select zs.nextval from dual\n       *\nERROR at line 1:\nORA-02289: sequence does not exist');
  });
  it('ORA-02289 marks the name of DROP SEQUENCE and ALTER SEQUENCE does not word it', async () => {
    expect(await sql('drop sequence zs;')).toContain('drop sequence zs\n              *');
    expect(await sql('alter sequence zs increment by 2;')).toContain('ORA-02289: sequence does not exist');
  });
  it('ALTER SEQUENCE INCREMENT BY flushes the cache', async () => {
    const out = flat(await sql('CREATE SEQUENCE zs START WITH 5 INCREMENT BY 5 MAXVALUE 100 CYCLE CACHE 3;', 'SELECT zs.nextval FROM dual;', 'ALTER SEQUENCE zs INCREMENT BY 10;', "SELECT last_number FROM user_sequences WHERE sequence_name = 'ZS';"));
    expect(out).toMatch(/LAST_NUMBER -+ 15/);
  });
  it('DESCRIBE spans LINESIZE', async () => {
    const out = await sql('CREATE TABLE zd (a NUMBER);', 'SET LINESIZE 150', 'DESC zd');
    expect(out).toContain(` ${'-'.repeat(83)} -------- ${'-'.repeat(56)}`);
  });
});
