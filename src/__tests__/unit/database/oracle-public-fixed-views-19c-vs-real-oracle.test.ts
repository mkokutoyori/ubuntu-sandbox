/*
 * Measured on Oracle 19c (19.9): an ordinary user reads only the V$ views granted
 * to PUBLIC (V$VERSION, V$NLS_PARAMETERS, V$OPTION, V$TIMEZONE_NAMES, V$OBJECT_USAGE...)
 * and gets ORA-00942 on the others (V$SESSION, V$PARAMETER...).
 * 2 of 3 cases fail before the fix; the witness (V$VERSION, already allowed) passes either way.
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

describe('public fixed views', () => {
  describe('public fixed views', () => {
    it('lets an ordinary user read V$NLS_PARAMETERS and V$OPTION', async () => {
      const out = await sql('create user u1 identified by u1;', 'grant create session to u1;', 'connect u1/u1', 'select count(*) from v$nls_parameters;', 'select count(*) from v$option;');
      expect(out).not.toMatch(/ORA-00942/);
    });
    it('refuses V$PARAMETER to an ordinary user', async () => {
      const out = await sql('create user u1 identified by u1;', 'grant create session to u1;', 'connect u1/u1', 'select count(*) from v$parameter;');
      expect(out).toMatch(/ORA-00942/);
    });
    it('witness: V$VERSION is readable', async () => {
      const out = await sql('create user u1 identified by u1;', 'grant create session to u1;', 'connect u1/u1', 'select count(*) from v$version;');
      expect(out).not.toMatch(/ORA-00942/);
    });
  });
});
