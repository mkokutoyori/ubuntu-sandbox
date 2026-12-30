/**
 * FILE_OPEN_FOR_BACKUP_INTENT crosses SMB and the server decides on its own
 * privileges, and `net share /grant` sets the permissions it names.
 *
 * Measured before the change: robocopy /B from a protected share stopped at
 * « ERROR 3 Accessing Source Directory » for a backup operator; `net share
 * /grant:user,read` was accepted and gave Everyone Full; a write into a share
 * whose root is refused never returned (endless climb to the parent).
 *
 * Authorities: MS-SMB2 2.2.13 (create option 0x00004000), MS-FSA 2.1.5.1 phase 4
 * (backup access with SeBackupPrivilege, restore access with SeRestorePrivilege),
 * Microsoft « net share » page (/grant syntax and levels).
 *
 * Before the change 7 of the 9 cases fall: robocopy and the two /grant cases on
 * their behaviour, the four others because the client could not send the option.
 * The witness passes either way. The last case does not fall, it hangs: it was
 * run alone, with the former WindowsFsAccess, and stopped after 50 s.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { IPAddress, SubnetMask, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Cable } from '@/network/hardware/Cable';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { dialSmbShare, type SmbConnection } from '@/network/devices/windows/server/smb/SmbClient';

const SECRET = 'Velo-du-dimanche-42';
const SHARE = '\\\\192.168.70.10\\Coffre';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
});

interface Lab {
  server: WindowsServer; client: WindowsServer;
  on(machine: WindowsServer, account: string, line: string): Promise<string>;
}

async function lab(): Promise<Lab> {
  const server = new WindowsServer('SRV');
  const client = new WindowsServer('POSTE');
  [server, client].forEach((machine, index) => {
    machine.powerOn();
    machine.getPorts()[0].configureIP(new IPAddress(`192.168.70.${10 + index}`), new SubnetMask('255.255.255.0'));
  });
  new Cable('c-1').connect(server.getPorts()[0], client.getPorts()[0]);
  const on = async (machine: WindowsServer, account: string, line: string): Promise<string> => {
    machine.setCurrentUser(account);
    return (await machine.executeCommand(line)).trim();
  };
  for (const machine of [server, client]) {
    for (const line of [
      `net user sauve ${SECRET} /add`, `net user julien ${SECRET} /add`, 'net localgroup "Backup Operators" sauve /add',
    ]) await on(machine, 'Administrator', line);
  }
  await on(server, 'Administrator', 'mkdir C:\\Coffre');
  await on(server, 'Administrator', 'net share Coffre=C:\\Coffre /grant:Everyone,FULL');
  await on(server, 'Administrator', 'echo 4200> C:\\Coffre\\paie.csv');
  await on(server, 'Administrator', 'icacls C:\\Coffre /inheritance:r /grant "Administrators:(OI)(CI)F"');
  await on(client, 'Administrator', 'mkdir C:\\Local');
  await on(client, 'Administrator', 'echo 9000> C:\\Local\\prime.csv');
  return { server, client, on };
}

function dial(l: Lab, username: string): SmbConnection {
  const { connection } = dialSmbShare({ tcpStack: l.client.getTcpStack(), targetIp: '192.168.70.10', shareName: 'Coffre', username, password: SECRET });
  return connection!;
}

describe('FILE_OPEN_FOR_BACKUP_INTENT over SMB', () => {
  it('witness: without the option the list decides for a backup operator too', async () => {
    const connection = dial(await lab(), 'sauve');
    expect(connection.read('paie.csv')).toEqual({ ok: false, error: 'Access is denied.' });
    expect(connection.write('essai.txt', 'x')).toEqual({ ok: false, error: 'Access is denied.' });
  });

  it('with the option, the account holding the two privileges on the server reads and writes', async () => {
    const l = await lab();
    const connection = dial(l, 'sauve');
    expect(connection.withBackupIntent(() => connection.read('paie.csv')).content?.trim()).toBe('4200');
    expect(connection.withBackupIntent(() => connection.write('essai.txt', 'x')).ok).toBe(true);
    expect(await l.on(l.server, 'Administrator', 'type C:\\Coffre\\essai.txt')).toBe('x');
    expect(connection.read('paie.csv').ok).toBe(false);
  });

  it('the option gives nothing to an account without the privileges', async () => {
    const connection = dial(await lab(), 'julien');
    expect(connection.withBackupIntent(() => connection.read('paie.csv'))).toEqual({ ok: false, error: 'Access is denied.' });
  });

  it('SeBackupPrivilege opens the reading, SeRestorePrivilege the writing', async () => {
    const l = await lab();
    l.server.userRights.assign('SeRestorePrivilege', ['S-1-5-32-544']);
    const connection = dial(l, 'sauve');
    expect(connection.withBackupIntent(() => connection.read('paie.csv')).ok).toBe(true);
    expect(connection.withBackupIntent(() => connection.write('essai.txt', 'x')).ok).toBe(false);
  });

  it('the permission of the share still limits a backup operator', async () => {
    const l = await lab();
    await l.on(l.server, 'Administrator', 'net share Lecture=C:\\Coffre /grant:Everyone,READ');
    const { connection } = dialSmbShare({ tcpStack: l.client.getTcpStack(), targetIp: '192.168.70.10', shareName: 'Lecture', username: 'sauve', password: SECRET });
    expect(connection!.withBackupIntent(() => connection!.read('paie.csv')).ok).toBe(true);
    expect(connection!.withBackupIntent(() => connection!.write('essai.txt', 'x')).ok).toBe(false);
  });

  it('robocopy /B copies from and to the protected share, robocopy without /B does not', async () => {
    const l = await lab();
    await l.on(l.client, 'sauve', `net use ${SHARE} /user:sauve ${SECRET}`);
    await l.on(l.client, 'sauve', `robocopy ${SHARE} C:\\Users\\Public\\Sans /R:0 /W:0`);
    expect(await l.on(l.client, 'sauve', 'dir /b C:\\Users\\Public\\Sans')).not.toContain('paie.csv');
    await l.on(l.client, 'sauve', `robocopy ${SHARE} C:\\Users\\Public\\Avec /B /R:0 /W:0`);
    expect(await l.on(l.client, 'sauve', 'type C:\\Users\\Public\\Avec\\paie.csv')).toBe('4200');
    await l.on(l.client, 'sauve', `robocopy C:\\Local ${SHARE} /B /R:0 /W:0`);
    expect(await l.on(l.server, 'Administrator', 'type C:\\Coffre\\prime.csv')).toBe('9000');
  });
});

describe('net share /grant', () => {
  it('gives the named accounts their level and nobody else', async () => {
    const l = await lab();
    await l.on(l.server, 'Administrator', 'net share Deux=C:\\Coffre /grant:julien,READ /grant:"Backup Operators",change');
    expect(l.server.smbShares.toView(l.server.smbShares.get('Deux')!).permissions).toEqual([
      { principal: 'julien', access: 'Read' }, { principal: 'Backup Operators', access: 'Change' },
    ]);
  });

  it('refuses a level that is not read, change or full', async () => {
    const l = await lab();
    expect(await l.on(l.server, 'Administrator', 'net share Trois=C:\\Coffre /grant:julien,write')).toContain('/GRANT:user,[READ | CHANGE | FULL]');
    expect(l.server.smbShares.get('Trois')).toBeUndefined();
  });
});

it('writing into a share that refuses even its root ends with a refusal', async () => {
  const l = await lab();
  await l.on(l.client, 'julien', `net use ${SHARE} /user:julien ${SECRET}`);
  expect(await l.on(l.client, 'julien', `echo x> ${SHARE}\\sous\\essai.txt`)).toMatch(/Access is denied|cannot find the path/);
});
