/**
 * Probe: the SMB negotiate picks a dialect both ends accept, the server's EnableSMB1Protocol / EnableSMB2Protocol / EncryptData /
 * RejectUnencryptedAccess decide, and the Windows views (Get-SmbSession, Close-SmbSession, Get-SmbConnection, Set-SmbShare) read and
 * act on the same session table as `net session`.
 *
 * Measured on the simulator before the change: every negotiate was answered `SMB 3.1.1` whatever the client offered; `smbclient -m`
 * was parsed and ignored, `--option` and `--client-protection` were refused as invalid options; `-L` stopped after the share list;
 * `EncryptData` and `RejectUnencryptedAccess` were stored and never read; `Set-SmbShare`, `Close-SmbSession` and `Get-SmbConnection`
 * did not exist; `Get-SmbSession` rendered as a list with a made-up `Shares` property and no `Dialect`; `net session /delete` removed
 * the row while the client's connection stayed open, so the client kept working under no session at all.
 *
 * Sources: samba tag samba-4.19.5 — `source3/lib/cmdline` (`-m/--max-protocol`, `--option name=value`, `--client-protection=
 * sign|encrypt|off` and its two parse errors), `lib/param/param_table.c` (enum_protocol and lpcfg_get_smb_protocol, so SMB2_10 prints
 * `SMB2`), `lib/param/loadparm.c` (client min protocol SMB2_02, server min protocol SMB2_02, server max protocol SMB3, the
 * "Ignoring invalid value" warning), `libcli/smb/smbXcli_base.c` (min above max is NT_STATUS_INVALID_PARAMETER_MIX),
 * `source3/lib/clidfs.c` (the "Protocol negotiation to server ... failed" line and the SMB3 encryption refusal), `source3/client/
 * client.c` (do_host_query prints "SMB1 disabled -- no workgroup available" when the client min protocol is above NT1). Microsoft
 * Learn: Get-SmbSession / Get-SmbConnection / Get-SmbShare / Get-SmbShareAccess default table columns and properties, Close-SmbSession
 * confirmation and -Force, "SMB security enhancements" (EncryptData per share or server; with RejectUnencryptedAccess left at $true a
 * client without SMB 3.x encryption gets Access denied). The NT_STATUS_CONNECTION_RESET a client offering only NT1 meets is the
 * status reported against a Windows server with SMBv1 disabled; the Dialect strings `2.02`/`2.10`/`3.02` follow the `3.00` of the
 * Microsoft example.
 *
 * Discriminated with `git stash push -- src/network src/powershell`: 13 of 16 cases fail before the change. Passing either way: the
 * witness that a default smbclient reads the share (the lab is sound), the non-regression that an SMB 3 client still reads an
 * encrypted share, and the RejectUnencryptedAccess $false case (before the change nothing was ever refused, so allowing passes too).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, IPAddress, SubnetMask } from '@/network/core/types';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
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

const NT1_ONLY = "--option='client min protocol=NT1' -m NT1";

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
  await ps('net user Administrator Le-coffre-est-ferme-2024');
  await ps('New-LocalUser -Name marie -Password (ConvertTo-SecureString "Trois-cafes-sans-sucre!" -AsPlainText -Force)');
  await ps('New-Item -ItemType Directory -Path C:\\Compta');
  await ps('Set-Content C:\\Compta\\clients.csv "id;client"');
  await ps('icacls C:\\Compta /grant "marie:(OI)(CI)M"');
  await ps('New-SmbShare -Name Compta -Path C:\\Compta -ChangeAccess marie');
  const smb = (args: string) => client.executeCommand(`smbclient ${args}`);
  const read = (options = '') => smb(`${options} //10.0.0.10/Compta -U 'marie%Trois-cafes-sans-sucre!' -c 'get clients.csv /tmp/c.csv'`);
  const list = (options = '') => smb(`${options} -L //10.0.0.10 -U 'marie%Trois-cafes-sans-sucre!'`);
  return { ps, station, read, list };
}

describe('SMB dialect negotiation', () => {
  it('witness: a default smbclient reads the share', async () => {
    const { read } = await lab();
    expect(await read()).toMatch(/getting file \\clients\.csv/);
  });

  it('smbclient -L ends with the SMB1 workgroup line of samba 4.19', async () => {
    const { list } = await lab();
    const out = await list();
    expect(out).toMatch(/Compta\s+Disk/);
    expect(out.trimEnd().split('\n').pop()).toBe('SMB1 disabled -- no workgroup available');
  });

  it('-m NT1 alone is below the default client min protocol and fails before any negotiate', async () => {
    const { list } = await lab();
    expect(await list('-m NT1')).toBe(
      'Protocol negotiation to server 10.0.0.10 (for a protocol between SMB2_02 and NT1) failed: NT_STATUS_INVALID_PARAMETER_MIX');
  });

  it('a client offering only NT1 is cut off by a server with SMB1 disabled', async () => {
    const { list } = await lab();
    expect(await list(NT1_ONLY)).toBe(
      'Protocol negotiation to server 10.0.0.10 (for a protocol between NT1 and NT1) failed: NT_STATUS_CONNECTION_RESET');
  });

  it('EnableSMB1Protocol $true lets that same client in', async () => {
    const { ps, list } = await lab();
    await ps('Set-SmbServerConfiguration -EnableSMB1Protocol $true -Force');
    const out = await list(NT1_ONLY);
    expect(out).toMatch(/Compta\s+Disk/);
    expect(out).not.toMatch(/SMB1 disabled/);
  });

  it('an unknown protocol name is ignored with the loadparm warning', async () => {
    const { list } = await lab();
    const out = await list('-m SMB9');
    expect(out.split('\n')[0]).toBe("WARNING: Ignoring invalid value 'SMB9' for parameter 'client max protocol'");
    expect(out).toMatch(/Compta\s+Disk/);
  });
});

describe('SMB encryption', () => {
  it('an encrypted share refuses an SMB 2.1 client with access denied', async () => {
    const { ps, read } = await lab();
    await ps('Set-SmbShare -Name Compta -EncryptData $true -Force');
    expect(await read('-m SMB2')).toBe('tree connect failed: NT_STATUS_ACCESS_DENIED');
  });

  it('non-regression: an SMB 3 client still reads the encrypted share', async () => {
    const { ps, read } = await lab();
    await ps('Set-SmbShare -Name Compta -EncryptData $true -Force');
    expect(await read()).toMatch(/getting file \\clients\.csv/);
  });

  it('RejectUnencryptedAccess $false lets the SMB 2.1 client in unencrypted', async () => {
    const { ps, read } = await lab();
    await ps('Set-SmbShare -Name Compta -EncryptData $true -Force');
    await ps('Set-SmbServerConfiguration -RejectUnencryptedAccess $false -Force');
    expect(await read('-m SMB2')).toMatch(/getting file \\clients\.csv/);
  });

  it('--client-protection=encrypt over SMB 2.1 fails with the clidfs.c message', async () => {
    const { read } = await lab();
    expect(await read('-m SMB2 --client-protection=encrypt')).toBe(
      "Encryption required and server doesn't support SMB3 encryption - failing connect");
  });

  it('Get-SmbShare carries EncryptData and renders the four documented columns', async () => {
    const { ps } = await lab();
    await ps('Set-SmbShare -Name Compta -EncryptData $true -Force');
    expect(await ps('Get-SmbShare')).toMatch(/^Name\s+ScopeName\s+Path\s+Description\s*$/m);
    expect(await ps('(Get-SmbShare -Name Compta).EncryptData')).toBe('True');
  });
});

describe('SMB sessions and connections', () => {
  it('Get-SmbSession renders the documented table with the client address and the qualified account', async () => {
    const { ps, station } = await lab();
    await station('net use Z: \\\\10.0.0.10\\Compta /user:marie Trois-cafes-sans-sucre!');
    const out = await ps('Get-SmbSession');
    expect(out).toMatch(/^SessionId\s+ClientComputerName\s+ClientUserName\s+NumOpens\s*$/m);
    expect(out).toMatch(/10\.0\.0\.40\s+SRV1\\marie\s+1/);
    expect(await ps('Get-SmbSession | Format-List *')).toMatch(/^Dialect\s+: 3\.1\.1\s*$/m);
  });

  it('Get-SmbConnection on the workstation shows the dialect and the encryption the server chose', async () => {
    const { ps, station } = await lab();
    await ps('Set-SmbShare -Name Compta -EncryptData $true -Force');
    await station('net use Z: \\\\10.0.0.10\\Compta /user:marie Trois-cafes-sans-sucre!');
    expect(await station('Get-SmbConnection')).toMatch(/^ServerName\s+ShareName\s+UserName\s+Credential\s+Dialect\s+NumOpens\s*$/m);
    const detail = await station('Get-SmbConnection | Format-List *');
    expect(detail).toMatch(/^ShareName\s+: Compta\s*$/m);
    expect(detail).toMatch(/^Dialect\s+: 3\.1\.1\s*$/m);
    expect(detail).toMatch(/^Encrypted\s+: True\s*$/m);
  });

  it('Close-SmbSession -Force closes the session on the wire', async () => {
    const { ps, station } = await lab();
    await station('net use Z: \\\\10.0.0.10\\Compta /user:marie Trois-cafes-sans-sucre!');
    await ps('Close-SmbSession -ClientComputerName 10.0.0.40 -Force');
    expect(await ps('Get-SmbSession')).toBe('');
    expect(await station('Get-SmbConnection')).toBe('');
  });

  it('net session /delete closes the transport too, so the next use reconnects under a new session', async () => {
    const { ps, station } = await lab();
    await station('net use Z: \\\\10.0.0.10\\Compta /user:marie Trois-cafes-sans-sucre!');
    const first = await ps('(Get-SmbSession).SessionId');
    await ps('net session \\\\10.0.0.40 /delete');
    expect(await station('Get-ChildItem Z:\\ | Select-Object -ExpandProperty Name')).toBe('clients.csv');
    const second = await ps('(Get-SmbSession).SessionId');
    expect(second).not.toBe('');
    expect(second).not.toBe(first);
  });
});

describe('smbd honours server min protocol', () => {
  it('a default smbd refuses an NT1-only client; server min protocol = NT1 accepts it', async () => {
    const server = new LinuxServer('linux-server', 'SMBSRV');
    const client = new LinuxPC('linux-pc', 'CLIENT');
    new Cable('c1').connect(server.getPorts()[0], client.getPorts()[0]);
    const mask = new SubnetMask('255.255.255.0');
    server.getPorts()[0].configureIP(new IPAddress('192.168.92.10'), mask);
    client.getPorts()[0].configureIP(new IPAddress('192.168.92.30'), mask);
    await server.executeCommand('mkdir -p /srv/docs; useradd -m alice; echo "alice:alicepw" | chpasswd');
    const conf = (extra: string) => `[global]\n   workgroup = LAB\n${extra}\n[docs]\n   path = /srv/docs\n   read only = yes\n`;
    server.writeFileFromEditor('/etc/samba/smb.conf', conf(''));
    await server.executeCommand('systemctl start smbd');
    const nt1 = () => client.executeCommand(`smbclient ${NT1_ONLY} -L //192.168.92.10 -U alice%alicepw`);
    expect(await nt1()).toBe(
      'Protocol negotiation to server 192.168.92.10 (for a protocol between NT1 and NT1) failed: NT_STATUS_CONNECTION_RESET');
    server.writeFileFromEditor('/etc/samba/smb.conf', conf('   server min protocol = NT1'));
    expect(await nt1()).toMatch(/docs\s+Disk/);
  });
});
