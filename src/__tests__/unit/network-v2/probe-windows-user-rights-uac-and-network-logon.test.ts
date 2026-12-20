/**
 * Probe: a Windows machine holds ONE user-rights assignment (the LSA policy that `secedit` exports and configures), the access token
 * `whoami` prints is derived from it and from the UAC settings of `HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System`,
 * the network logon rights decide every SMB session setup, and the remote UAC restriction filters a local administrator's network
 * token.
 *
 * Measured on the simulator before the change: `whoami /priv` printed one of two hardcoded lists (24 privileges for any member of
 * Administrators, 5 for anyone else, on a server as on a client); `whoami /groups` printed `Well-known` as a type, `BUILTIN\` before a
 * local group, the label last and no INTERACTIVE, CONSOLE LOGON, Authenticated Users or S-1-5-114 row; a new local group got a SID in
 * the BUILTIN domain (`S-1-5-32-10xx`); `secedit /export /areas USER_RIGHTS` wrote no `[Privilege Rights]` and `/configure` ignored
 * it; the Policies\System key did not exist; nothing evaluated SeNetworkLogonRight / SeDenyNetworkLogonRight; a local member of
 * Administrators other than the built-in account opened C$ over SMB with a full token.
 *
 * Sources: two captured `secedit /export` files, a Windows Server 2016 default (aventistech.com, "Deploy Security Template to Windows
 * 2016 Server", the default secpol.cfg, its [Privilege Rights] and its Policies\System [Registry Values]) and a client (wporter.org,
 * "Adventures with secedit.exe and PowerShell, pt. 1": Guest written by name, SIDs as `*S-…`, holders sorted by SID); a captured
 * `whoami /all` of a filtered administrator token (HackTricks "Access Tokens": label first, `Well-known group`, `Group used for deny
 * only` on S-1-5-114 and BUILTIN\Administrators, the five privileges a filtered token keeps). Microsoft Learn: Privilege Constants
 * (display names), "User Account Control settings and configuration" (EnableLUA, FilterAdministratorToken and their defaults),
 * KB 951016 "User Account Control and remote restrictions" (LocalAccountTokenFilterPolicy, 0 builds a filtered token), "Deny access to
 * this computer from the network" (the right supersedes the allow right), Win32 error 1385 and the 4625 status 0xC000015B.
 *
 * Discriminated with `git stash push -- src/network src/powershell`: 11 of 17 cases fail before the change. Passing either way: the
 * built-in Administrator's privilege list on a server (the 24 privileges the old hardcoded list happened to hold), a standard user's
 * five privileges on a client (same reason), a configured SeShutdownPrivilege showing in a standard user's token (the old list held it
 * for everyone; the server case above is what discriminates it), the standard user who still maps the share once local administrators
 * are denied network logon (witness that the lab and the share work), a wrong password that keeps answering 1326 under the deny right
 * (credentials are checked before the logon right, as LSA does), and LocalAccountTokenFilterPolicy = 1 (the old code never filtered a
 * network token, so an administrator always opened C$).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, IPAddress, SubnetMask } from '@/network/core/types';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
});

const ADMIN_PASSWORD = 'Le-coffre-est-ferme-2024';
const TECH_PASSWORD = 'Cle-du-placard-a-balais-42';
const MARIE_PASSWORD = 'Trois-cafes-sans-sucre!';

const DENY_LOCAL_ADMINISTRATORS = '[Unicode]`r`nUnicode=yes`r`n[Privilege Rights]`r`nSeDenyNetworkLogonRight = *S-1-5-114`r`n[Version]`r`nsignature="$CHICAGO$"`r`nRevision=1';

async function lab() {
  const server = new WindowsServer('SRV1');
  const client = new LinuxPC('linux-pc', 'CLIENT');
  const workstation = new WindowsPC('windows-pc', 'POSTE');
  const sw = new GenericSwitch('switch-generic', 'SW1');
  new Cable('c1').connect(server.getPorts()[0], sw.getPorts()[0]);
  new Cable('c2').connect(client.getPorts()[0], sw.getPorts()[1]);
  new Cable('c3').connect(workstation.getPorts()[0], sw.getPorts()[2]);
  const mask = new SubnetMask('255.255.255.0');
  server.getPorts()[0].configureIP(new IPAddress('10.0.0.10'), mask);
  client.getPorts()[0].configureIP(new IPAddress('10.0.0.30'), mask);
  workstation.getPorts()[0].configureIP(new IPAddress('10.0.0.40'), mask);
  server.setCurrentUser('Administrator');
  const shell = PowerShellSubShell.create(server).subShell;
  const ps = async (line: string) => (await shell.processLine(line)).output.join('\n');
  const workstationShell = PowerShellSubShell.create(workstation).subShell;
  const station = async (line: string) => (await workstationShell.processLine(line)).output.join('\n');
  await ps(`net user Administrator ${ADMIN_PASSWORD}`);
  await ps(`New-LocalUser -Name marie -Password (ConvertTo-SecureString "${MARIE_PASSWORD}" -AsPlainText -Force)`);
  await ps(`New-LocalUser -Name adm-tech -Password (ConvertTo-SecureString "${TECH_PASSWORD}" -AsPlainText -Force)`);
  await ps('Add-LocalGroupMember -Group Administrators -Member adm-tech');
  await ps('New-Item -ItemType Directory -Path C:\\Compta');
  await ps('Set-Content C:\\Compta\\clients.csv "id;client"');
  await ps('icacls C:\\Compta /grant "marie:(OI)(CI)M"');
  await ps('New-SmbShare -Name Compta -Path C:\\Compta -ChangeAccess marie');
  const as = async (user: string, line: string) => {
    server.setCurrentUser(user);
    try { return await server.executeCommand(line); } finally { server.setCurrentUser('Administrator'); }
  };
  const denyLocalAdministrators = async () => {
    await ps(`Set-Content -Path C:\\deny.inf -Value "${DENY_LOCAL_ADMINISTRATORS.replace(/"/g, '`"').replace(/\$/g, '`$')}"`);
    return ps('secedit /configure /db C:\\Windows\\security\\local.sdb /cfg C:\\deny.inf /areas USER_RIGHTS');
  };
  const smbclient = (user: string, password: string) => client.executeCommand(`smbclient //10.0.0.10/C$ -U '${user}%${password}' -c ls`);
  return { server, workstation, ps, station, as, denyLocalAdministrators, smbclient };
}

const privilegeNames = (out: string): string[] => [...out.matchAll(/^(Se\w+Privilege)\s/gm)].map((m) => m[1]);

describe('whoami reads the token the user-rights assignment and UAC build', () => {
  it('passes either way: the built-in Administrator on a server holds the 24 privileges of the stand-alone server defaults', async () => {
    const { ps } = await lab();
    const names = privilegeNames(await ps('whoami /priv'));
    expect(names).toHaveLength(24);
    expect(names[0]).toBe('SeIncreaseQuotaPrivilege');
    expect(names.at(-1)).toBe('SeDelegateSessionUserImpersonatePrivilege');
  });

  it('a standard user on a server holds only the two privileges Everyone and Users carry there', async () => {
    const { as } = await lab();
    expect(privilegeNames(await as('marie', 'whoami /priv'))).toEqual(['SeChangeNotifyPrivilege', 'SeIncreaseWorkingSetPrivilege']);
  });

  it('passes either way: a standard user on a client holds the five privileges of the client defaults', async () => {
    const { workstation } = await lab();
    expect(privilegeNames(await workstation.executeCommand('whoami /priv'))).toEqual([
      'SeShutdownPrivilege', 'SeChangeNotifyPrivilege', 'SeUndockPrivilege', 'SeIncreaseWorkingSetPrivilege', 'SeTimeZonePrivilege',
    ]);
  });

  it('whoami /groups puts the label first and lists the logon SIDs of an interactive console logon', async () => {
    const { ps } = await lab();
    const rows = (await ps('whoami /groups')).split('\n');
    const first = rows.findIndex((line) => line.startsWith('====')) + 1;
    expect(rows[first]).toMatch(/^Mandatory Label\\High Mandatory Level\s+Label\s+S-1-16-12288\s*$/);
    expect(rows).toContainEqual(expect.stringMatching(/^NT AUTHORITY\\Local account and member of Administrators group\s+Well-known group\s+S-1-5-114\s+Mandatory group, Enabled by default, Enabled group$/));
    expect(rows).toContainEqual(expect.stringMatching(/^BUILTIN\\Administrators\s+Alias\s+S-1-5-32-544\s+Mandatory group, Enabled by default, Enabled group, Group owner$/));
    expect(rows).toContainEqual(expect.stringMatching(/^CONSOLE LOGON\s+Well-known group\s+S-1-2-1\s+/));
    expect(rows).toContainEqual(expect.stringMatching(/^NT AUTHORITY\\INTERACTIVE\s+Well-known group\s+S-1-5-4\s+/));
  });

  it('a local administrator other than the built-in account works with a filtered token', async () => {
    const { as } = await lab();
    const groups = await as('adm-tech', 'whoami /groups');
    expect(groups).toMatch(/^Mandatory Label\\Medium Mandatory Level\s+Label\s+S-1-16-8192\s*$/m);
    expect(groups).toMatch(/^BUILTIN\\Administrators\s+Alias\s+S-1-5-32-544\s+Group used for deny only$/m);
    expect(groups).toMatch(/^NT AUTHORITY\\Local account and member of Administrators group\s+Well-known group\s+S-1-5-114\s+Group used for deny only$/m);
    expect(privilegeNames(await as('adm-tech', 'whoami /priv'))).toEqual([
      'SeShutdownPrivilege', 'SeChangeNotifyPrivilege', 'SeUndockPrivilege', 'SeIncreaseWorkingSetPrivilege', 'SeTimeZonePrivilege',
    ]);
  });

  it('a local group lives in the machine domain and whoami names it HOST\\group', async () => {
    const { ps, as } = await lab();
    await ps('New-LocalGroup -Name Comptables');
    await ps('Add-LocalGroupMember -Group Comptables -Member marie');
    expect(await as('marie', 'whoami /groups')).toMatch(/^SRV1\\Comptables\s+Alias\s+S-1-5-21-\d+-\d+-\d+-\d+\s+Mandatory group, Enabled by default, Enabled group$/m);
  });

  it('the UAC settings live in Policies\\System with the Windows Server defaults', async () => {
    const { ps } = await lab();
    const out = await ps('Get-ItemProperty HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System | Format-List EnableLUA,ConsentPromptBehaviorAdmin,FilterAdministratorToken');
    expect(out).toMatch(/^EnableLUA\s+: 1$/m);
    expect(out).toMatch(/^ConsentPromptBehaviorAdmin\s+: 5$/m);
    expect(out).toMatch(/^FilterAdministratorToken\s+: 0$/m);
  });
});

describe('secedit reads and writes the one user-rights assignment', () => {
  it('exports [Privilege Rights] as the Windows Server 2016 default export does', async () => {
    const { ps } = await lab();
    await ps('secedit /export /cfg C:\\rights.inf /areas USER_RIGHTS');
    const text = await ps('Get-Content C:\\rights.inf');
    expect(text).toMatch(/^\[Privilege Rights\]$/m);
    expect(text).toMatch(/^SeNetworkLogonRight = \*S-1-1-0,\*S-1-5-32-544,\*S-1-5-32-545,\*S-1-5-32-551$/m);
    expect(text).toMatch(/^SeImpersonatePrivilege = \*S-1-5-19,\*S-1-5-20,\*S-1-5-32-544,\*S-1-5-6$/m);
    expect(text).not.toMatch(/^\[System Access\]$/m);
  });

  it('passes either way: a configured assignment reaches the token: Users granted SeShutdownPrivilege shows in a standard user whoami /priv', async () => {
    const { ps, as } = await lab();
    await ps('Set-Content -Path C:\\shutdown.inf -Value "[Privilege Rights]`r`nSeShutdownPrivilege = *S-1-5-32-544,*S-1-5-32-545"');
    await ps('secedit /configure /db C:\\Windows\\security\\local.sdb /cfg C:\\shutdown.inf /areas USER_RIGHTS');
    expect(privilegeNames(await as('marie', 'whoami /priv'))).toContain('SeShutdownPrivilege');
  });
});

describe('the network logon rights decide the SMB session setup', () => {
  it('denying S-1-5-114 refuses the built-in Administrator with Win32 error 1385', async () => {
    const { station, denyLocalAdministrators } = await lab();
    expect(await denyLocalAdministrators()).toMatch(/^The task has completed successfully\.$/m);
    const out = await station(`net use \\\\10.0.0.10\\C$ /user:SRV1\\Administrator ${ADMIN_PASSWORD}`);
    expect(out).toMatch(/^System error 1385 has occurred\.$/m);
    expect(out).toMatch(/^Logon failure: the user has not been granted the requested logon type at this computer\.$/m);
  });

  it('the refused logon is a 4625 with status 0xC000015B', async () => {
    const { ps, station, denyLocalAdministrators } = await lab();
    await denyLocalAdministrators();
    await station(`net use \\\\10.0.0.10\\C$ /user:SRV1\\Administrator ${ADMIN_PASSWORD}`);
    const event = await ps("Get-WinEvent -FilterHashtable @{LogName='Security';Id=4625} -MaxEvents 1 | Format-List Message");
    expect(event).toMatch(/Failure Reason:\s+The user has not been granted the requested logon type at this machine\./);
    expect(event).toMatch(/Status:\s+0xC000015B/);
  });

  it('smbclient reports NT_STATUS_LOGON_TYPE_NOT_GRANTED', async () => {
    const { smbclient, denyLocalAdministrators } = await lab();
    await denyLocalAdministrators();
    expect(await smbclient('Administrator', ADMIN_PASSWORD)).toBe('session setup failed: NT_STATUS_LOGON_TYPE_NOT_GRANTED');
  });

  it('passes either way: a standard user still maps the share (witness)', async () => {
    const { station, denyLocalAdministrators } = await lab();
    await denyLocalAdministrators();
    expect(await station(`net use Y: \\\\10.0.0.10\\Compta /user:marie ${MARIE_PASSWORD}`)).toMatch(/^The command completed successfully\.$/m);
  });

  it('passes either way: a wrong password keeps answering 1326 under the deny right', async () => {
    const { station, denyLocalAdministrators } = await lab();
    await denyLocalAdministrators();
    expect(await station('net use \\\\10.0.0.10\\C$ /user:SRV1\\Administrator wrong')).toMatch(/^System error 1326 has occurred\.$/m);
  });
});

describe('UAC remote restrictions filter a local administrator over SMB', () => {
  it('a local administrator other than the built-in account is refused C$', async () => {
    const { station } = await lab();
    const out = await station(`net use \\\\10.0.0.10\\C$ /user:SRV1\\adm-tech ${TECH_PASSWORD}`);
    expect(out).toMatch(/^System error 5 has occurred\.$/m);
    expect(await station(`net use \\\\10.0.0.10\\C$ /user:SRV1\\Administrator ${ADMIN_PASSWORD}`)).toMatch(/^The command completed successfully\.$/m);
  });

  it('passes either way: LocalAccountTokenFilterPolicy = 1 builds an elevated network token', async () => {
    const { ps, station } = await lab();
    await ps('Set-ItemProperty -Path HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System -Name LocalAccountTokenFilterPolicy -Value 1 -Type DWord');
    expect(await station(`net use \\\\10.0.0.10\\C$ /user:SRV1\\adm-tech ${TECH_PASSWORD}`)).toMatch(/^The command completed successfully\.$/m);
  });

  it('FilterAdministratorToken = 1 puts the built-in Administrator under the same restriction', async () => {
    const { ps, station } = await lab();
    await ps('Set-ItemProperty -Path HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System -Name FilterAdministratorToken -Value 1');
    expect(await station(`net use \\\\10.0.0.10\\C$ /user:SRV1\\Administrator ${ADMIN_PASSWORD}`)).toMatch(/^System error 5 has occurred\.$/m);
  });
});
