/*
 * Measured on Oracle 19c EE 19.9 (q120): DBMS_CRYPTO.HASH(raw, 1..6) is MD4, MD5, SHA-1, SHA-256, SHA-384, SHA-512
 * of the bytes; another type is ORA-28827 with the DBMS_CRYPTO_FFI/DBMS_CRYPTO frames. It was ORA-00904 here.
 * Before the fix 3 of 3 cases fail.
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


const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset pagesize 0\n${lines.join('\n')}\nEXIT\nEOF`);

const hash = (type: number) => sql(`select 'h='||dbms_crypto.hash(utl_raw.cast_to_raw('abc'),${type}) from dual;`);

describe('DBMS_CRYPTO.HASH against 19c', () => {
  it('MD4, MD5 and SHA-1', async () => {
    expect(await hash(1)).toContain('h=A448017AAF21D8525FC10AE87AA6729D');
    expect(await hash(2)).toContain('h=900150983CD24FB0D6963F7D28E17F72');
    expect(await hash(3)).toContain('h=A9993E364706816ABA3E25717850C26C9CD0D89D');
  });
  it('SHA-2 family', async () => {
    expect(await hash(4)).toContain('h=BA7816BF8F01CFEA414140DE5DAE2223B00361A396177A9CB410FF61F20015AD');
    expect(await hash(6)).toContain('h=DDAF35A193617ABACC417349AE20413112E6FA4E89A97EA20A9EEEE64B55D39A2192992A274FC1A836BA3C23A3FEEBBD454D4423643CE80E2A9AC94FA54CA49F');
  });
  it('unknown type', async () => {
    const out = await hash(9);
    expect(out).toContain('ORA-28827: invalid cipher type passed');
    expect(out).toContain('ORA-06512: at "SYS.DBMS_CRYPTO", line 72');
  });
});
