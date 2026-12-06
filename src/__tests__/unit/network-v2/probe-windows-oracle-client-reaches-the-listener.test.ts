/**
 * Probe — an Oracle Instant Client on a Windows machine (sqlplus.exe,
 * tnsping.exe on PATH) reuses the one client path of the Linux hosts
 * (installOracleClientHooks): the query crosses the wire to the listener.
 * Every Windows PC ships the client (sqlplus.exe, tnsping.exe) and nothing of the server; one whose sqlplus.exe was deleted does not know the command. Discriminated
 * with `git stash push -q -- src/network`: 4 of 5 cases fall on the base
 * (no installOracleInstantClient, no sqlplus/tnsping dispatch). Pass either
 * way: "a bare Windows has no sqlplus" (non-regression of the real default).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, IPAddress, SubnetMask } from '@/network/core/types';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
});

async function lab() {
  const windows = new WindowsPC('windows-pc', 'WINCLIENT');
  const database = new LinuxServer('linux-server', 'DBHOST');
  const sw = new GenericSwitch('switch-generic', 'SW1');
  new Cable('c1').connect(windows.getPorts()[0], sw.getPorts()[0]);
  new Cable('c2').connect(database.getPorts()[0], sw.getPorts()[1]);
  const mask = new SubnetMask('255.255.255.0');
  windows.getPorts()[0].configureIP(new IPAddress('10.20.0.10'), mask);
  database.getPorts()[0].configureIP(new IPAddress('10.20.0.20'), mask);
  await database.executeCommand('systemctl start oracle-ohasd');
  return { windows, database };
}

describe('Oracle client on Windows', () => {
  it('every Windows PC ships the client, and one whose sqlplus.exe was deleted does not know it', async () => {
    const { windows } = await lab();
    expect(await windows.executeCommand('where sqlplus')).toContain('sqlplus.exe');
    await windows.executeCommand('del C:\\oracle\\instantclient_19_23\\sqlplus.exe');
    expect(await windows.executeCommand('sqlplus -S system/oracle@10.20.0.20:1521/ORCL')).toMatch(/not recognized/);
  });

  it('runs a query against the remote listener once the client is installed', async () => {
    const { windows } = await lab();
    windows.installOracleInstantClient();
    const out = await windows.executeCommand('cmd.exe /c "echo SELECT 777 FROM DUAL; | sqlplus -S system/oracle@10.20.0.20:1521/ORCL"');
    expect(out).toContain('777');
  });

  it('sends the query over the wire', async () => {
    const { windows, database } = await lab();
    windows.installOracleInstantClient();
    const before = database.getPorts()[0].getCounters().framesIn;
    await windows.executeCommand('cmd.exe /c "echo SELECT 1 FROM DUAL; | sqlplus -S system/oracle@10.20.0.20:1521/ORCL"');
    expect(database.getPorts()[0].getCounters().framesIn).toBeGreaterThan(before);
  });

  it('tnsping answers OK for a live listener', async () => {
    const { windows } = await lab();
    windows.installOracleInstantClient();
    expect(await windows.executeCommand('tnsping 10.20.0.20:1521/ORCL')).toMatch(/OK/);
  });

  it('fails tnsping when the listener is down', async () => {
    const { windows, database } = await lab();
    windows.installOracleInstantClient();
    await database.executeCommand('systemctl stop oracle-ohasd');
    expect(await windows.executeCommand('tnsping 10.20.0.20:1521/ORCL')).toMatch(/TNS-/);
  });
});
