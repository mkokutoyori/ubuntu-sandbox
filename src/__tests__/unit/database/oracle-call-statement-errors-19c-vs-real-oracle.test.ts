/*
 * Measured on Oracle 19c (19.9), batteries q234/q235: a call statement followed by a stray token (`begin foo bar; end;`) lists
 * ":= . ( @ % ;" (the database-link "@" included) and substitutes ":=" , where the simulator listed ":= . ( % ;" and substituted ";"; and
 * PLS-00363 for a literal passed to an OUT parameter points at the opening quote of the literal. 3 of 3 fail before.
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


const sql = async (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset pagesize 0\n${lines.join('\n')}\nEXIT\nEOF`);

describe('call statement errors vs real Oracle 19c', () => {
  it('lists the symbols expected after a call, "@" included', async () => {
    expect(await sql('begin foo bar; end;', '/')).toContain(':= . ( @ % ;');
  });
  it('substitutes ":=" for the stray token', async () => {
    expect(await sql('begin foo bar; end;', '/')).toContain('The symbol ":=" was substituted for "BAR" to continue.');
  });
  it('points PLS-00363 at the opening quote of a literal', async () => {
    const out = await sql('create or replace procedure p1(y out number) as begin y := 1; end;', '/', "declare y number; begin p1('lit'); end;", '/');
    expect(out).toContain('ORA-06550: line 1, column 28:\nPLS-00363');
  });
});
