/**
 * Probe — SMB signing is negotiated, and a drive mapping carries its own
 * signing and encryption requirements to the session it opens.
 *
 * Measured before the change: `New-SmbMapping -RequireIntegrity` and
 * `-RequirePrivacy` were refused ("cannot be honoured here"), because the
 * mapping handed only a server, a share and a credential to the dialer, and
 * the reconnection of a dropped mapping redialled with no requirement at
 * all; `RequireSecuritySignature` was stored by `Set-SmbServerConfiguration`
 * and read by nothing; `Get-SmbConnection` had no `Signed` property.
 *
 * Sources. MS-SMB2 (protocol document v20260928): §3.2.4.2.3, the client
 * sets SMB2_NEGOTIATE_SIGNING_REQUIRED in its SecurityMode when it requires
 * signing; §3.2.5.2, the server's SIGNING_REQUIRED bit sets
 * Connection.RequireSigning; §3.2.5.3.1, Session.SigningRequired is the
 * client's own requirement or Connection.RequireSigning, and a session
 * granted SMB2_SESSION_FLAG_ENCRYPT_DATA is encrypted rather than signed;
 * §3.3.5.4, the server sets SIGNING_REQUIRED when RequireMessageSigning;
 * §3.3.5.5.3 step 5, the server's session is signed when the client asked
 * for it or the server requires it. Microsoft Learn, "Overview of Server
 * Message Block signing": for SMB 2.02 and later a connection is signed when
 * either end requires it, "Only if both have signing set to 0 will signing
 * not occur", and EnableSecuritySignature "is ignored" for SMB2+.
 * MSFT_SmbConnection: `Signed` follows `Encrypted`, and "If the SMB
 * connection is encrypted (the Encrypted property is True) then the Signed
 * property will be set to False, even though an encrypted connection is
 * also signed." New-SmbMapping: -RequireIntegrity "Indicates that SMB
 * signing is required for the mapped drive.", -RequirePrivacy "Indicates
 * that SMB encryption is required for the mapped drive.", both Boolean.
 * PowerShell 7.6.0 (engine/ArgumentTypeConverterAttribute.cs CheckBoolValue,
 * resources/ExtendedTypeSystem.resx InvalidCastExceptionForBooleanArgumentValue,
 * resources/ParameterBinderStrings.resx ParameterArgumentTransformationError):
 * a Boolean parameter takes a Boolean or a number, and a string is refused
 * with "Cannot convert value "System.String" to type "System.Boolean".
 * Boolean parameters accept only Boolean values and numbers, such as $True,
 * $False, 1 or 0.".
 *
 * Also measured and fixed in the same change: a refused mapping printed the
 * net.exe frame ("System error 5 has occurred." and a blank line) inside the
 * cmdlet's error, where the redirector's message alone belongs (the plain
 * text the reconnection path already used); Set-SmbServerConfiguration took
 * any string for `$false` and printed its errors as
 * `Set-Smbserverconfiguration:`.
 *
 * Discrimination with `git stash`: 12 of the 13 cases fail before the change.
 * Passes either way: the WITNESS, a default mapping that reads the share and
 * reports the 3.1.1 dialect unencrypted (the lab is sound).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, IPAddress, SubnetMask, MACAddress } from '@/network/core/types';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  EquipmentRegistry.resetInstance();
  Logger.reset();
});

type Shell = (line: string) => Promise<string>;

function shellOf(device: WindowsPC): Shell {
  const sub = PowerShellSubShell.create(device).subShell;
  return async (line) => (await sub.processLine(line)).output.join('\n');
}

const CREDENTIAL = '-UserName marie -Password Trois-cafes-sans-sucre!';

async function lab(): Promise<{ server: Shell; station: Shell }> {
  const host = new WindowsServer('SRV1');
  const pc = new WindowsPC('windows-pc', 'POSTE');
  const sw = new GenericSwitch('switch-generic', 'SW1');
  for (const device of [host, pc, sw]) device.powerOn();
  new Cable('c1').connect(host.getPorts()[0], sw.getPorts()[0]);
  new Cable('c2').connect(pc.getPorts()[0], sw.getPorts()[1]);
  const mask = new SubnetMask('255.255.255.0');
  host.getPorts()[0].configureIP(new IPAddress('10.0.0.10'), mask);
  pc.getPorts()[0].configureIP(new IPAddress('10.0.0.40'), mask);
  host.setCurrentUser('Administrator');
  const server = shellOf(host);
  const station = shellOf(pc);
  await server('New-LocalUser -Name marie -Password (ConvertTo-SecureString "Trois-cafes-sans-sucre!" -AsPlainText -Force)');
  await server('New-Item -ItemType Directory -Path C:\\Compta');
  await server('Set-Content C:\\Compta\\clients.csv "id;client"');
  await server('icacls C:\\Compta /grant "marie:(OI)(CI)M"');
  await server('New-SmbShare -Name Compta -Path C:\\Compta -ChangeAccess marie');
  return { server, station };
}

const connection = (station: Shell) => station('Get-SmbConnection | Format-List *');

async function sambaLab(): Promise<Shell> {
  const samba = new LinuxServer('linux-server', 'SMBSRV');
  const pc = new WindowsPC('windows-pc', 'POSTE');
  const sw = new GenericSwitch('switch-generic', 'SW1');
  for (const device of [samba, pc, sw]) device.powerOn();
  new Cable('c1').connect(samba.getPorts()[0], sw.getPorts()[0]);
  new Cable('c2').connect(pc.getPorts()[0], sw.getPorts()[1]);
  const mask = new SubnetMask('255.255.255.0');
  samba.getPorts()[0].configureIP(new IPAddress('10.0.0.20'), mask);
  pc.getPorts()[0].configureIP(new IPAddress('10.0.0.40'), mask);
  await samba.executeCommand('mkdir -p /srv/work');
  await samba.executeCommand('useradd -m alice; echo "alice:alicepw" | chpasswd');
  await samba.executeCommand('chown alice /srv/work');
  samba.writeFileFromEditor('/etc/samba/smb.conf', '[global]\n   server max protocol = SMB2_10\n\n[work]\n   path = /srv/work\n   writable = yes\n');
  await samba.executeCommand('systemctl start smbd');
  return shellOf(pc);
}

describe('SMB signing is negotiated and a mapping carries its requirements', () => {
  it('WITNESS: a default mapping reads the share over SMB 3.1.1, unencrypted', async () => {
    const { station } = await lab();
    await station(`New-SmbMapping -LocalPath Z: -RemotePath \\\\10.0.0.10\\Compta ${CREDENTIAL}`);
    expect(await station('Get-ChildItem Z:\\ -Name')).toBe('clients.csv');
    const detail = await connection(station);
    expect(detail).toMatch(/^Dialect\s+: 3\.1\.1\s*$/m);
    expect(detail).toMatch(/^Encrypted\s+: False\s*$/m);
  }, 60_000);

  it('neither end requires signing: the connection is not signed', async () => {
    const { station } = await lab();
    await station('net use Z: \\\\10.0.0.10\\Compta /user:marie Trois-cafes-sans-sucre!');
    expect(await connection(station)).toMatch(/^Signed\s+: False\s*$/m);
  }, 60_000);

  it('the server requires signing: the connection is signed', async () => {
    const { server, station } = await lab();
    await server('Set-SmbServerConfiguration -RequireSecuritySignature $true -Force');
    await station('net use Z: \\\\10.0.0.10\\Compta /user:marie Trois-cafes-sans-sucre!');
    expect(await connection(station)).toMatch(/^Signed\s+: True\s*$/m);
  }, 60_000);

  it('-RequireIntegrity $true: the mapping is made and its connection is signed', async () => {
    const { station } = await lab();
    const made = await station(`New-SmbMapping -LocalPath Z: -RemotePath \\\\10.0.0.10\\Compta ${CREDENTIAL} -RequireIntegrity $true`);
    expect(made).toMatch(/^OK\s+Z:\s+\\\\10\.0\.0\.10\\Compta/m);
    expect(await connection(station)).toMatch(/^Signed\s+: True\s*$/m);
  }, 60_000);

  it('-RequireIntegrity $false asks for nothing more than the default', async () => {
    const { station } = await lab();
    await station(`New-SmbMapping -LocalPath Z: -RemotePath \\\\10.0.0.10\\Compta ${CREDENTIAL} -RequireIntegrity $false`);
    expect(await connection(station)).toMatch(/^Signed\s+: False\s*$/m);
  }, 60_000);

  it('-RequirePrivacy $true: a share that does not demand encryption is encrypted for this mapping', async () => {
    const { station } = await lab();
    await station(`New-SmbMapping -LocalPath Z: -RemotePath \\\\10.0.0.10\\Compta ${CREDENTIAL} -RequirePrivacy $true`);
    expect(await station('Get-ChildItem Z:\\ -Name')).toBe('clients.csv');
    const detail = await connection(station);
    expect(detail).toMatch(/^Encrypted\s+: True\s*$/m);
    expect(detail).toMatch(/^Signed\s+: False\s*$/m);
  }, 60_000);

  it('the client requires signing for every connection: a plain net use is signed', async () => {
    const { station } = await lab();
    expect(await station('(Get-SmbClientConfiguration).RequireSecuritySignature')).toBe('False');
    await station('Set-SmbClientConfiguration -RequireSecuritySignature $true -Force');
    expect(await station('(Get-SmbClientConfiguration).RequireSecuritySignature')).toBe('True');
    expect(await station('(Get-ItemProperty HKLM:\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters).RequireSecuritySignature')).toBe('1');
    await station('net use Z: \\\\10.0.0.10\\Compta /user:marie Trois-cafes-sans-sucre!');
    expect(await connection(station)).toMatch(/^Signed\s+: True\s*$/m);
  }, 60_000);

  it('an encrypted connection reads Signed False even when the server requires signing', async () => {
    const { server, station } = await lab();
    await server('Set-SmbServerConfiguration -RequireSecuritySignature $true -Force');
    await server('Set-SmbShare -Name Compta -EncryptData $true -Force');
    await station('net use Z: \\\\10.0.0.10\\Compta /user:marie Trois-cafes-sans-sucre!');
    const detail = await connection(station);
    expect(detail).toMatch(/^Encrypted\s+: True\s*$/m);
    expect(detail).toMatch(/^Signed\s+: False\s*$/m);
  }, 60_000);

  it('the reconnection of a dropped mapping keeps the encryption it required', async () => {
    const { server, station } = await lab();
    await station(`New-SmbMapping -LocalPath Z: -RemotePath \\\\10.0.0.10\\Compta ${CREDENTIAL} -RequirePrivacy $true`);
    await server('Close-SmbSession -ClientComputerName 10.0.0.40 -Force');
    expect(await station('Get-ChildItem Z:\\ -Name')).toBe('clients.csv');
    expect(await connection(station)).toMatch(/^Encrypted\s+: True\s*$/m);
  }, 60_000);

  it('the reconnection of a dropped mapping keeps the signing it required', async () => {
    const { server, station } = await lab();
    await station(`New-SmbMapping -LocalPath Z: -RemotePath \\\\10.0.0.10\\Compta ${CREDENTIAL} -RequireIntegrity $true`);
    await server('Close-SmbSession -ClientComputerName 10.0.0.40 -Force');
    expect(await station('Get-ChildItem Z:\\ -Name')).toBe('clients.csv');
    expect(await connection(station)).toMatch(/^Signed\s+: True\s*$/m);
  }, 60_000);

  it('-RequirePrivacy $true to a server that stops at SMB 2.1 is refused, and nothing is mapped', async () => {
    const station = await sambaLab();
    expect(await station('New-SmbMapping -LocalPath W: -RemotePath \\\\10.0.0.20\\work -UserName alice -Password alicepw -RequirePrivacy $true'))
      .toBe('New-SmbMapping: Access is denied.');
    expect(await station('Get-SmbMapping')).toBe('');
  }, 60_000);

  it('the same SMB 2.1 server is signed when the mapping requires integrity', async () => {
    const station = await sambaLab();
    await station('New-SmbMapping -LocalPath W: -RemotePath \\\\10.0.0.20\\work -UserName alice -Password alicepw -RequireIntegrity $true');
    const detail = await connection(station);
    expect(detail).toMatch(/^Dialect\s+: 2\.10\s*$/m);
    expect(detail).toMatch(/^Signed\s+: True\s*$/m);
  }, 60_000);

  it('Set-SmbServerConfiguration refuses a string for a Boolean setting, under its own name, and keeps the value', async () => {
    const { server } = await lab();
    expect(await server('Set-SmbServerConfiguration -RequireSecuritySignature oui -Force')).toBe(
      'Set-SmbServerConfiguration: Cannot process argument transformation on parameter \'RequireSecuritySignature\'. '
      + 'Cannot convert value "System.String" to type "System.Boolean". '
      + 'Boolean parameters accept only Boolean values and numbers, such as $True, $False, 1 or 0.',
    );
    expect(await server('(Get-SmbServerConfiguration).RequireSecuritySignature')).toBe('False');
  }, 60_000);

  it('a string for a Boolean requirement is refused with the binder text, and nothing is mapped', async () => {
    const { station } = await lab();
    expect(await station(`New-SmbMapping -LocalPath Z: -RemotePath \\\\10.0.0.10\\Compta ${CREDENTIAL} -RequirePrivacy oui`)).toBe(
      'New-SmbMapping: Cannot process argument transformation on parameter \'RequirePrivacy\'. '
      + 'Cannot convert value "System.String" to type "System.Boolean". '
      + 'Boolean parameters accept only Boolean values and numbers, such as $True, $False, 1 or 0.',
    );
    expect(await station('Get-SmbMapping')).toBe('');
  }, 60_000);
});
