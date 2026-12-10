/**
 * Sequences against Oracle Database Free 23.26.4 (docker), one script on both sides: ORDER_FLAG of DBA_SEQUENCES was always N (Oracle: Y after CREATE SEQUENCE ... ORDER), the default MAXVALUE was 999999999
 * (Oracle: 1.0000E+28 in SQL*Plus), the heading of seq.NEXTVAL / seq.CURRVAL was the written text (Oracle: NEXTVAL / CURRVAL), two NEXTVAL of one sequence in one row returned two values (Oracle: the same one),
 * ALTER SEQUENCE refused NOORDER / NOMAXVALUE / NOMINVALUE and accepted START WITH, exhaustion threw a bare JavaScript error (Oracle: ORA-08004), the bounds were never checked (ORA-04002/04004/04005/04006/04007/04008/04009/04010,
 * ORA-02283 for START WITH in ALTER) and a synonym of a dropped sequence stayed VALID in USER_OBJECTS (Oracle: INVALID).
 * Discrimination (git stash of the tracked sources): 12 of 13 cases fail before the fix; the witness passes either way.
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

describe('catalogue and headings', () => {
  it('witness: a plain sequence is listed with its defaults', async () => {
    expect(flat(await sql("CREATE SEQUENCE zq1;", "SELECT cycle_flag || order_flag || cache_size AS x FROM dba_sequences WHERE sequence_name = 'ZQ1';"))).toContain('NN20');
  });
  it('stores ORDER and shows it', async () => {
    expect(flat(await sql('CREATE SEQUENCE zq2 ORDER;', "SELECT order_flag AS x FROM dba_sequences WHERE sequence_name = 'ZQ2';"))).toMatch(/X -+ Y/);
  });
  it('defaults MAXVALUE to 1E28', async () => {
    expect(await sql('CREATE SEQUENCE zq3;', "SELECT max_value FROM dba_sequences WHERE sequence_name = 'ZQ3';")).toContain('1.0000E+28');
  });
  it('heads seq.NEXTVAL and seq.CURRVAL by the pseudo-column', async () => {
    const out = flat(await sql('CREATE SEQUENCE zq4;', 'SELECT zq4.NEXTVAL, zq4.CURRVAL FROM dual;'));
    expect(out).toContain('NEXTVAL CURRVAL');
  });
  it('returns one value for two NEXTVAL in one row', async () => {
    expect(flat(await sql('CREATE SEQUENCE zq5;', 'SELECT zq5.NEXTVAL a, zq5.NEXTVAL b FROM dual;'))).toMatch(/A B -+ -+ 1 1/);
  });
});

describe('ALTER SEQUENCE and bounds', () => {
  beforeEach(async () => { await sql('CREATE SEQUENCE zq6 START WITH 5 MAXVALUE 10 INCREMENT BY 3;', 'SELECT zq6.NEXTVAL FROM dual;'); });
  it('accepts NOCACHE NOORDER NOCYCLE and applies them', async () => {
    expect(await sql('ALTER SEQUENCE zq6 INCREMENT BY 1 NOCACHE NOORDER NOCYCLE;')).toContain('Sequence altered.');
  });
  it('refuses START WITH', async () => { expect(await sql('ALTER SEQUENCE zq6 START WITH 3;')).toContain('ORA-02283'); });
  it('refuses MAXVALUE below the current value', async () => { expect(await sql('ALTER SEQUENCE zq6 MAXVALUE 4;')).toContain('ORA-04009'); });
  it('refuses MINVALUE above the current value', async () => { expect(await sql('ALTER SEQUENCE zq6 MINVALUE 50 MAXVALUE 100;')).toContain('ORA-04007'); });
  it('refuses INCREMENT 0 and an increment as wide as the range', async () => {
    expect(await sql('ALTER SEQUENCE zq6 INCREMENT BY 0;')).toContain('ORA-04002');
    expect(await sql('ALTER SEQUENCE zq6 INCREMENT BY 20;')).toContain('ORA-04005');
  });
  it('answers ORA-08004 once the maximum is reached', async () => {
    await sql('SELECT zq6.NEXTVAL FROM dual;');
    expect(flat(await sql('SELECT zq6.NEXTVAL FROM dual;'))).toContain('ORA-08004: Sequence SYS.ZQ6.NEXTVAL exceeds MAXVALUE and cannot be instantiated.');
  });
  it('checks CREATE bounds', async () => {
    expect(await sql('CREATE SEQUENCE zq7 START WITH 0 MINVALUE 1;')).toContain('ORA-04006');
    expect(await sql('CREATE SEQUENCE zq8 START WITH 20 MAXVALUE 10;')).toContain('ORA-04008');
    expect(await sql('CREATE SEQUENCE zq9 MINVALUE 10 MAXVALUE 5;')).toContain('ORA-04004');
    expect(await sql('CREATE SEQUENCE zq10 CACHE 1;')).toContain('ORA-04010');
  });
});

describe('synonym of a sequence', () => {
  it('turns INVALID when its target is dropped, VALID before', async () => {
    await sql('CREATE SEQUENCE zq11;', 'CREATE SYNONYM zq11s FOR zq11;');
    expect(flat(await sql("SELECT status FROM user_objects WHERE object_name = 'ZQ11S';"))).toContain('VALID');
    await sql('DROP SEQUENCE zq11;');
    expect(flat(await sql("SELECT status FROM user_objects WHERE object_name = 'ZQ11S';"))).toContain('INVALID');
  });
});
