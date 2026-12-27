/**
 * An administrator is not above NTFS: the list decides, the owner may rewrite
 * it, takeown changes the owner through SeTakeOwnershipPrivilege and robocopy
 * /B goes through SeBackupPrivilege and SeRestorePrivilege. Measured before the
 * fix: any administrator passed every list, a file always belonged to the
 * administrators, an owner without administrator rights could not run icacls,
 * takeown did not exist and robocopy ignored /B and /ZB.
 *
 * Authorities: official_docs windows-commands (takeown, robocopy), the usage
 * text of takeown.exe 10.0.14393 captured by strontic.github.io/xcyclopedia,
 * success and prompt lines captured on rakhesh.com and winhelponline.com,
 * ownership refusal on learn.microsoft.com Q&A 1662199, the robocopy refusal in
 * Stack Overflow question 27397930, its « Accessing Source Directory » line on
 * hahndorf.eu. The path that ends the ownership refusal is not attested.
 *
 * Discrimination (production files checked out before the fix): 7 cases of 8 fall,
 * the witness passes either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

const VAULT = 'C:\\Coffre';
const FILE = `${VAULT}\\paie.csv`;

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
});

async function lab() {
  const server = new WindowsServer('SRV');
  server.powerOn();
  for (const line of [
    'net user julien Velo-du-dimanche-42 /add', 'net user marie Velo-du-dimanche-43 /add', 'net localgroup "Backup Operators" marie /add',
    `mkdir ${VAULT}`, `icacls ${VAULT} /grant "julien:(OI)(CI)F"`,
  ]) await server.executeCommand(line);
  server.setCurrentUser('julien');
  await server.executeCommand(`echo 4200> ${FILE}`);
  await server.executeCommand(`icacls ${FILE} /inheritance:r /grant "julien:F"`);
  await server.executeCommand(`icacls ${VAULT} /inheritance:r /grant "julien:(OI)(CI)F"`);
  const cmd = async (line: string): Promise<string> => (await server.executeCommand(line)).trim();
  const as = (account: string): void => server.setCurrentUser(account);
  return { server, cmd, as };
}

describe('NTFS, the owner of a file and the two backup privileges', () => {
  it('witness: the account named by the list reads its file', async () => {
    const { cmd } = await lab();
    expect(await cmd(`type ${FILE}`)).toBe('4200');
  });

  it('the creator owns the file and rewrites its list without being an administrator', async () => {
    const { server, cmd } = await lab();
    const shell = PowerShellSubShell.create(server).subShell;
    expect((await shell.processLine(`(Get-Acl ${FILE}).Owner`)).output.join('').trim()).toBe('SRV\\julien');
    expect(await cmd(`icacls ${FILE} /grant "marie:R"`)).toContain('Successfully processed 1 files');
  });

  it('an administrator that the list does not name is refused, by the list and by icacls', async () => {
    const { cmd, as } = await lab();
    as('Administrator');
    expect(await cmd(`type ${FILE}`)).toBe('Access is denied.');
    expect(await cmd(`icacls ${FILE} /grant "Administrators:F"`)).toContain(`${FILE}: Access is denied.`);
  });

  it('takeown /A gives the file to the group, and the owner may then rewrite the list', async () => {
    const { cmd, as } = await lab();
    as('Administrator');
    expect(await cmd(`takeown /F ${VAULT} /A`)).toBe(`SUCCESS: The file (or folder): "${VAULT}" now owned by the administrators group.`);
    expect(await cmd(`takeown /F ${FILE} /A`)).toBe(`SUCCESS: The file (or folder): "${FILE}" now owned by the administrators group.`);
    expect(await cmd(`type ${FILE}`)).toBe('Access is denied.');
    expect(await cmd(`icacls ${FILE} /grant "Administrators:F"`)).toContain('Successfully processed 1 files');
    expect(await cmd(`type ${FILE}`)).toBe('4200');
  });

  it('takeown needs the privilege, which a policy can withdraw', async () => {
    const { server, cmd, as } = await lab();
    as('marie');
    const refusal = `ERROR: The current logged on user does not have ownership privileges on the file (or folder) "${FILE}".`;
    expect(await cmd(`takeown /F ${FILE}`)).toBe(refusal);
    as('Administrator');
    expect(await cmd(`takeown /F ${FILE}`)).toBe(`SUCCESS: The file (or folder): "${FILE}" now owned by user "SRV\\Administrator".`);
    server.userRights.assign('SeTakeOwnershipPrivilege', []);
    as('julien');
    await cmd(`echo x> ${VAULT}\\autre.txt`);
    as('Administrator');
    expect(await cmd(`takeown /F ${VAULT}\\autre.txt`)).toContain('does not have ownership privileges');
  });

  it('takeown /R asks before it replaces the list of a folder it cannot read, /D answers', async () => {
    const { cmd, as } = await lab();
    as('Administrator');
    const skipped = await cmd(`takeown /F ${VAULT} /R /D N`);
    expect(skipped).toBe(`SUCCESS: The file (or folder): "${VAULT}" now owned by user "SRV\\Administrator".`);
    const taken = await cmd(`takeown /F ${VAULT} /R /D Y`);
    expect(taken).toContain(`"${FILE}" now owned by user "SRV\\Administrator".`);
    expect(await cmd(`icacls ${VAULT}`)).toMatch(/^C:\\Coffre SRV\\Administrator:\(OI\)\(CI\)\(F\)\n\nSuccessfully/);
    expect(await cmd(`takeown /F ${VAULT} /D Y`)).toBe('ERROR: Invalid syntax.\nType "TAKEOWN /?" for usage.');
    expect(await cmd('takeown -help')).toBe('ERROR: Invalid argument/option - \'-help\'.\nType "TAKEOWN /?" for usage.');
  });

  it('robocopy is stopped by the list, and /B passes it with the two backup rights', async () => {
    const { server, cmd, as } = await lab();
    as('marie');
    const refused = await cmd(`robocopy ${VAULT} C:\\Users\\Public\\sauvegarde /R:0`);
    expect(refused).toMatch(/ERROR 5 \(0x00000005\) Accessing Source Directory C:\\Coffre\\\nAccess is denied\./);
    expect(await cmd(`robocopy ${VAULT} C:\\Users\\Public\\sauvegarde /B /R:0`)).toMatch(/Files :\s+1\s+1/);
    expect(server.getFileSystem().readFile('C:\\Users\\Public\\sauvegarde\\paie.csv').content?.trim()).toBe('4200');
  });

  it('robocopy /B and /ZB stop at once without the two rights', async () => {
    const { cmd, as } = await lab();
    as('julien');
    for (const mode of ['/B', '/ZB']) {
      expect(await cmd(`robocopy ${VAULT} C:\\Users\\Public\\copie ${mode}`)).toContain(
        'ERROR : You do not have the Backup and Restore Files user rights.\n*****  You need these to perform Backup copies (/B or /ZB).');
    }
  });
});
