/*
 * Probe: a Windows client of an Oracle TCPS listener. `tnsping` on a WindowsPC read no wallet (the sqlnet.ora lookup used the Linux
 * ORACLE_HOME path), so `tcps://` always ended in ORA-28759, and there was no `orapki.exe`. Now `installOracleInstantClient(dir,
 * { administrator: true })` also installs `orapki.exe` (the Instant Client packages do not ship it; it belongs to the full client), orapki
 * runs on the Windows file system (a path with backslashes or slashes), and the client reads `sqlnet.ora` from `%TNS_ADMIN%` or from
 * `<client directory>\network\admin`, then the wallet its WALLET_LOCATION names. The wallet is the same JSON record as on Linux.
 *
 * Measured before the change: 2 of 4 cases fall (orapki.exe builds a wallet; the TCPS tnsping); the witness (no wallet gives ORA-28759) and the
 * not-recognised case (no administrator client, no orapki) pass either way. No real orapki.exe output exists to port; the layout is the Linux one.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import '../new_firewall/fortigateBatteryHarness';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); EquipmentRegistry.resetInstance();
});

const WALLET = '/u01/app/oracle/wallet';
const HOME = '/u01/app/oracle/product/19c/dbhome_1';
const CLIENT = 'C:\\oracle\\instantclient_19_23';
const LISTENER_TCPS = `printf 'LISTENER_TCPS =\\n  (DESCRIPTION =\\n    (ADDRESS = (PROTOCOL = TCPS)(HOST = 10.10.10.10)(PORT = 2484))\\n  )\\nWALLET_LOCATION =\\n  (SOURCE =\\n    (METHOD = FILE)\\n    (METHOD_DATA =\\n      (DIRECTORY = ${WALLET})\\n    )\\n  )\\n' >> ${HOME}/network/admin/listener.ora`;

async function lab(withWallet: boolean) {
  const server = new LinuxServer('linux-server', 'DB', 0, 0);
  const client = new WindowsPC('windows-pc', 'WIN', 0, 0);
  server.powerOn(); client.powerOn();
  new Cable('c').connect(client.getPort('eth0')!, server.getPort('eth0')!);
  await client.executeCommand('netsh interface ip set address "Ethernet 0" static 10.10.10.20 255.255.255.0');
  await server.executeCommand('systemctl start oracle-ohasd');
  await server.executeCommand('ip link set eth0 up');
  await server.executeCommand('ip addr add 10.10.10.10/24 dev eth0');
  await server.executeCommand(`orapki wallet create -wallet ${WALLET} -auto_login -pwd WalletPasswd123`);
  await server.executeCommand(`orapki wallet add -wallet ${WALLET} -dn "CN=db.corp.local" -keysize 2048 -self_signed -validity 365 -pwd WalletPasswd123`);
  await server.executeCommand(`orapki wallet export -wallet ${WALLET} -dn "CN=db.corp.local" -cert /tmp/server.crt`);
  await server.executeCommand('lsnrctl status');
  await server.executeCommand(LISTENER_TCPS);
  await server.executeCommand('lsnrctl reload');
  client.installOracleInstantClient(CLIENT, { administrator: true });
  if (withWallet) {
    const certificate = await server.executeCommand('cat /tmp/server.crt');
    client.getFileSystem().mkdirp('C:\\temp');
    client.getFileSystem().createFile('C:\\temp\\server.crt', certificate);
    await client.executeCommand('orapki wallet create -wallet C:\\wallet -auto_login -pwd ClientPasswd123');
    await client.executeCommand('orapki wallet add -wallet C:\\wallet -trusted_cert -cert C:\\temp\\server.crt -pwd ClientPasswd123');
    client.getFileSystem().mkdirp(`${CLIENT}\\network\\admin`);
    client.getFileSystem().createFile(`${CLIENT}\\network\\admin\\sqlnet.ora`, 'WALLET_LOCATION = (SOURCE = (METHOD = FILE)(METHOD_DATA = (DIRECTORY = C:\\wallet)))\n');
  }
  return { server, client };
}

describe('Windows client of an Oracle TCPS listener', () => {
  it('witness: a Windows client with no wallet gets ORA-28759', async () => {
    const { client } = await lab(false);
    expect(await client.executeCommand('tnsping tcps://10.10.10.10:2484/ORCL')).toContain('ORA-28759');
  });

  it('orapki.exe builds a wallet on the Windows file system', async () => {
    const { client } = await lab(true);
    const shown = await client.executeCommand('orapki wallet display -wallet C:\\wallet -pwd ClientPasswd123');
    expect(shown).toContain('Trusted Certificates');
    expect(shown).toContain('CN=db.corp.local');
  });

  it('a Windows client trusting the server certificate reaches the TCPS endpoint', async () => {
    const { client } = await lab(true);
    expect(await client.executeCommand('tnsping tcps://10.10.10.10:2484/ORCL')).toContain('OK');
  });

  it('orapki is not recognised where the administrator client is not installed', async () => {
    const { client } = await lab(false);
    client.installOracleInstantClient('C:\\oracle\\basic');
    const other = new WindowsPC('windows-pc', 'W2', 0, 0);
    expect(await other.executeCommand('orapki wallet display -wallet C:\\w')).toContain('is not recognized');
  });
});
