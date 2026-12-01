/*
 * Probe: `sqlplus / as sysdba @/home/oracle/scripts/health.sql` typed at a terminal prompt of the Lumiere lab (ORA-PRD) opened the REPL at "SQL>" without running the script:
 * SqlPlusSubShell.create handed the @file argument to the login and never fed it to the session, so the script the user named printed nothing, and a script ending in EXIT
 * (health.sql does) never closed the session. The batch runner (runSqlPlusScript, `sqlplus -s ... @file` through executeCommand) already did both; the interactive shell now runs
 * the script after the login, prints its output under the banner, and a shell whose start script ended in EXIT is never pushed (exitedAtLaunch) on the terminal, the sub-shell
 * stack and the legacy launch alike. SQL*Plus User's Guide: sqlplus [connect] @file runs the script after the login, and stays at the prompt when the script does not exit.
 *
 * Discriminated with git stash on src: 3 of 4 fall before the fix; the witness (a script without EXIT still leaves the REPL open) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';
import { reinstallDefaultShells } from '@/shell';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';

beforeEach(() => {
  __setSuperuserIsOsdba(true);
  reinstallDefaultShells();
  EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
});

const key = (k: string) => ({ key: k, ctrlKey: false, altKey: false, metaKey: false, shiftKey: false });
const settle = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function terminal() {
  const server = new LinuxServer('linux-server', 'ORA-PRD');
  server.powerOn();
  await server.executeCommand("cat > /tmp/with_exit.sql <<'E'\nSELECT instance_name FROM v$instance;\nEXIT\nE");
  await server.executeCommand("cat > /tmp/no_exit.sql <<'E'\nSELECT instance_name FROM v$instance;\nE");
  const session = new LinuxTerminalSession('t', server);
  const type = async (command: string) => {
    const before = session.lines.length;
    session.setInput(command);
    session.handleKey(key('Enter'));
    await settle(400);
    return session.lines.slice(before + 1).map((l) => l.text);
  };
  return { session, type };
}

describe('sqlplus / as sysdba @script typed at a terminal', () => {
  it('WITNESS: a script without EXIT leaves the session at the SQL> prompt', async () => {
    const { session, type } = await terminal();
    await type('sqlplus / as sysdba @/tmp/no_exit.sql');
    expect(session.getPrompt()).toContain('SQL>');
  });

  it('the script runs after the login and its rows are printed', async () => {
    const { type } = await terminal();
    const output = (await type('sqlplus / as sysdba @/tmp/no_exit.sql')).join('\n');
    expect(output).toContain('ORCL');
    expect(output).toContain('1 row selected.');
  });

  it('a script that ends in EXIT closes the session and the shell prompt comes back', async () => {
    const { session, type } = await terminal();
    await type('sqlplus / as sysdba @/tmp/with_exit.sql');
    expect(session.getPrompt()).not.toContain('SQL>');
  });

  it('the same line with -s prints the rows and no banner', async () => {
    const { type } = await terminal();
    const output = (await type('sqlplus -s / as sysdba @/tmp/with_exit.sql')).join('\n');
    expect(output).toContain('ORCL');
    expect(output).not.toContain('SQL*Plus: Release');
  });
});
