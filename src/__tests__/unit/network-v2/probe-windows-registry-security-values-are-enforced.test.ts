/**
 * Probe — registry values that decide something: LmCompatibilityLevel, Schannel protocols, RunAsPPL, LanmanServer parameters,
 * Run and RunOnce.
 *
 * Measured before the change: none of these keys existed or was read, Win32_StartupCommand was an invalid class, and smbclient
 * refused --option='client ntlmv2 auth=no'.
 *
 * Authority: Microsoft Learn, "Network security: LAN Manager authentication level" (level 5 refuses LM and NTLM), "Transport Layer
 * Security (TLS) registry settings", "Protocols in TLS/SSL (Schannel SSP)" (1.0 to 1.3 enabled on Windows Server 2022),
 * "Configure added LSA protection" (System event 12), "Run and RunOnce Registry Keys", "Win32_StartupCommand class"; samba-4.15.13
 * docs-xml/smbdotconf/security/clientntlmv2auth.xml and lib/param/loadparm.c (the deprecation warning).
 *
 * Discrimination: all 7 cases fail before the change.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { IPAddress, MACAddress, SubnetMask, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { Cable } from '@/network/hardware/Cable';
import { Hub } from '@/network/devices/Hub';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { schannelServerPolicy } from '@/network/devices/windows/SchannelProtocols';

const PASSWORD = 'Bureau-2024!';
const LSA = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Lsa';
const RUN = 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run';
const PARAMETERS = 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters';

async function lab() {
  const server = new WindowsServer('SRV');
  const linux = new LinuxPC('linux-pc', 'CLI', 0, 0);
  const client = new WindowsPC('windows-pc', 'PC1');
  const hub = new Hub('H1', 8);
  [server, linux, client].forEach((device, index) => {
    new Cable(`c${index}`).connect(device.getPorts()[0], hub.getPorts()[index]);
    device.getPorts()[0].configureIP(new IPAddress(`10.0.0.${index + 1}`), new SubnetMask('255.255.255.0'));
  });
  server.setCurrentUser('Administrator');
  const shell = PowerShellSubShell.create(server as never).subShell;
  const ps = async (line: string): Promise<string> => (await shell.processLine(line)).output.join('\n');
  await ps(`net user alice ${PASSWORD}`);
  await ps('net localgroup "Remote Desktop Users" alice /add');
  await ps('Set-ItemProperty "HKLM:\\System\\CurrentControlSet\\Control\\Terminal Server" -Name fDenyTSConnections -Value 0');
  await ps('New-Item -ItemType Directory C:\\Compta | Out-Null');
  await ps('New-SmbShare -Name Compta -Path C:\\Compta -FullAccess Everyone | Out-Null');
  const smb = (option = ''): Promise<string> => linux.executeCommand(`smbclient //10.0.0.1/Compta -U 'alice%${PASSWORD}' ${option} -c 'pwd'`);
  const signIn = (): void => {
    const connection = client.openRdpDesktop('10.0.0.1', 3389, 'alice', PASSWORD);
    if (connection === null || 'stage' in connection) throw new Error('no session');
  };
  return { server, ps, smb, signIn };
}

describe('registry values that decide', () => {
  beforeEach(() => { restoreProductionDefaults(); EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); });

  it('LmCompatibilityLevel 5 refuses an NTLM version 1 answer and keeps version 2', async () => {
    const { ps, smb } = await lab();
    const first = await smb("--option='client ntlmv2 auth=no'");
    expect(first).toContain('WARNING: The "client ntlmv2 auth" option is deprecated');
    expect(first).toContain('Current directory is');
    expect(await ps("Get-WinEvent -FilterHashtable @{LogName='Security';Id=4624} -MaxEvents 1 | Format-List Message")).toContain('NTLM V1');
    await ps(`Set-ItemProperty ${LSA} -Name LmCompatibilityLevel -Value 5 -Type DWord`);
    expect(await smb("--option='client ntlmv2 auth=no'")).toContain('session setup failed: NT_STATUS_LOGON_FAILURE');
    expect(await smb()).toContain('Current directory is');
  });

  it('a Schannel key switches a protocol version off', async () => {
    const { server, ps } = await lab();
    expect(schannelServerPolicy(server.registry).protocols).toEqual(['1.0', '1.1', '1.2', '1.3']);
    const key = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\SecurityProviders\\SCHANNEL\\Protocols\\TLS 1.1\\Server';
    await ps(`New-Item "${key}" -Force | Out-Null`);
    await ps(`Set-ItemProperty "${key}" -Name Enabled -Value 0 -Type DWord`);
    expect(schannelServerPolicy(server.registry).protocols).toEqual(['1.0', '1.2', '1.3']);
  });

  it('RunAsPPL is reported by Wininit at the next start only', async () => {
    const { server, ps } = await lab();
    const event = "Get-WinEvent -FilterHashtable @{LogName='System';ProviderName='Microsoft-Windows-Wininit'} | Format-List Id,Message";
    await ps(`Set-ItemProperty ${LSA} -Name RunAsPPL -Value 1 -Type DWord`);
    expect(await ps(event)).not.toContain('level: 4');
    server.powerOff();
    server.powerOn();
    expect(await ps(event)).toContain('LSASS.exe was started as a protected process with level: 4');
  });

  it('LanmanServer parameters and Set-SmbServerConfiguration are one store', async () => {
    const { ps } = await lab();
    await ps('Set-SmbServerConfiguration -RequireSecuritySignature $true -Force');
    expect(await ps(`(Get-ItemProperty ${PARAMETERS}).RequireSecuritySignature`)).toContain('1');
    await ps(`Set-ItemProperty ${PARAMETERS} -Name SMB1 -Value 1 -Type DWord`);
    expect(await ps('(Get-SmbServerConfiguration).EnableSMB1Protocol')).toContain('True');
  });

  it('Run starts a program at each new sign-in, with the account that signs in', async () => {
    const { server, ps, signIn } = await lab();
    await ps(`Set-ItemProperty ${RUN} -Name Aide -Value C:\\Windows\\System32\\notepad.exe`);
    expect(await ps('Get-Process notepad')).toContain('Cannot find a process');
    signIn();
    expect(await ps('(Get-Process notepad -IncludeUserName).UserName')).toContain('SRV\\alice');
    server.logoffRdpSession(2);
    expect(await ps('Get-Process notepad')).toContain('Cannot find a process');
  });

  it('RunOnce runs its command once, in the hive of an administrator, and erases it', async () => {
    const { ps, signIn } = await lab();
    await ps('net localgroup Administrators alice /add');
    await ps(`Set-ItemProperty ${RUN}Once -Name Une -Value 'powershell.exe -Command "whoami >> C:\\Users\\Public\\qui.txt"'`);
    signIn();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(await ps('Get-Content C:\\Users\\Public\\qui.txt')).toMatch(/srv\\alice/i);
    expect(await ps(`(Get-Item ${RUN}Once).Property`)).not.toContain('Une');
  });

  it('Win32_StartupCommand lists the entries with their place', async () => {
    const { ps } = await lab();
    await ps(`Set-ItemProperty ${RUN} -Name Aide -Value notepad.exe`);
    const listed = await ps('Get-CimInstance Win32_StartupCommand | Format-List Name,Command,Location,User');
    expect(listed).toMatch(/^Location : HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run$/m);
    expect(listed).toMatch(/^User\s+: Public$/m);
  });
});
