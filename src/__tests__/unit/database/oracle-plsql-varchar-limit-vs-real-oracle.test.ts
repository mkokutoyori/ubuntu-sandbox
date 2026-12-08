/**
 * PL/SQL character variables against Oracle Database Free 23.26.4 (docker): a VARCHAR2(n) variable refuses a longer string with ORA-06502 `PL/SQL: value or conversion error: character string buffer too small` followed by
 * ORA-06512 `at line 1` - on an assignment, on an initial value, on a concatenation that grows it and on SELECT ... INTO; a string that fits (the exact length, NULL, `n CHAR`) is accepted.
 * Not closed (TODO.md): CHAR(n) padding and byte semantics of a multi-byte string.
 * Discrimination (git stash -- src/database): 4 of 5 cases fail before; the witness (a string that fits) passes either way.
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

const run = (block: string) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${block}\n/\nEXIT\nEOF`);
const TOO_SMALL = 'ORA-06502: PL/SQL: value or conversion error: character string buffer too small\nORA-06512: at line 1';

describe('VARCHAR2(n) variables', () => {
  it('witness: a string that fits, NULL and a CHAR length are accepted', async () => {
    const out = await run("declare x varchar2(3); y varchar2(10 char); begin x := null; x := 'abc'; y := 'abcdefghij'; end;");
    expect(out).toContain('PL/SQL procedure successfully completed.');
  });
  it('an assignment that is too long', async () => {
    expect(await run("declare x varchar2(2); begin x := 'abc'; end;")).toContain(TOO_SMALL);
  });
  it('an initial value that is too long', async () => {
    expect(await run("declare x varchar2(3) := 'abcd'; begin null; end;")).toContain(TOO_SMALL);
  });
  it('a concatenation that grows the variable', async () => {
    expect(await run("declare x varchar2(5); begin x := 'abcde'; x := x || 'f'; end;")).toContain(TOO_SMALL);
  });
  it('SELECT INTO a variable that is too small', async () => {
    expect(await run("declare x varchar2(3); begin select 'abcdef' into x from dual; end;")).toContain(TOO_SMALL);
  });
});
