/**
 * Sequence definitions against Oracle Database Free 23.26.4 (docker), b184 battery: ORDER with NOORDER is ORA-02282 (caret under the second keyword), a cycling ascending sequence needs an explicit MAXVALUE
 * (ORA-04015, checked before the CACHE rule), SHARING=NONE parses, and DBA_SEQUENCES.LAST_NUMBER follows the cache blocks across a cycle (21 after eight values of a 5..20 cycle cached by 2) instead of running past MAXVALUE.
 * Discrimination (git stash -- src/database): 4 of 5 cases fail before; the witness (CACHE 1 alone is ORA-04010) passes either way.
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

describe('sequence definitions', () => {
  it('WITNESS: CACHE 1 alone is ORA-04010', async () => {
    expect(await sql('create sequence c##z_s cache 1;')).toContain('ORA-04010: the number of values to CACHE must be greater than 1');
  });
  it('ORDER NOORDER is ORA-02282 under the second keyword', async () => {
    expect(await sql('create sequence c##z_s order noorder;')).toContain('create sequence c##z_s order noorder\n                             *\nERROR at line 1:\nORA-02282: duplicate or conflicting ORDER/NOORDER specifications');
  });
  it('a cycling ascending sequence needs MAXVALUE', async () => {
    expect(await sql('create sequence c##z_s cache 1 cycle;')).toContain('ORA-04015: MAXVALUE must be specified for ascending sequences that cycle.');
  });
  it('SHARING=NONE parses', async () => {
    expect(await sql('create sequence c##z_s sharing=none;')).toContain('Sequence created.');
  });
  it('LAST_NUMBER follows the cache blocks across a cycle', async () => {
    const draws = Array.from({ length: 8 }, () => 'select c##z_s.nextval from dual;');
    const out = flat(await sql('create sequence c##z_s start with 5 increment by 5 maxvalue 20 cycle cache 2;', ...draws, "select last_number from dba_sequences where sequence_name = 'C##Z_S';"));
    expect(out).toContain('LAST_NUMBER ----------- 21');
  });
});
