/**
 * Probe: PowerShell remoting between two Windows machines, as chapter 14 of the Windows Server book uses it.
 *
 * References (rule 8): PowerShell 7.6 sources (github.com/PowerShell/PowerShell: RemotingErrorIdStrings.resx, ParameterBinderStrings.resx,
 * Metadata.resx) for the client messages and the null collection refusal; official_docs windows-commands for winrm; the Export-Certificate and
 * Enter-PSSession pages. Entering a session interactively is covered by probe-enter-pssession.
 *
 * Measured before the change: a server did not listen on 5985, `TrustedHosts` did not exist,
 * `New-PSSession`/`Copy-Item -ToSession` were absent or local, `Export-Certificate` was not recognized, a filtered local administrator was
 * admitted, `Get-LocalGroupMember` printed bare names, and `Listener?Address=*+Transport=HTTP` was split in two arguments.
 *
 * Discrimination (git stash push -- src/network src/powershell src/terminal src/shell): 11 of 13 cases fall on the base. Two pass either
 * way: the WITNESS (the ping proves the lab) and the objects emitted before a `continue`, a non-regression case for the loop signals that now
 * carry the values already emitted.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

const SERVER = '10.0.0.1';
const PASSWORD = 'Passw0rd!';
const CREDENTIAL = `-Credential (New-Object PSCredential "tech",(ConvertTo-SecureString "${PASSWORD}" -AsPlainText -Force))`;

let onServer: (line: string) => Promise<string>;
let onClient: (line: string) => Promise<string>;

beforeEach(async () => {
  EquipmentRegistry.getInstance().clear();
  const server = new WindowsServer('SRV');
  const client = new WindowsPC('windows-pc', 'PC');
  const sw = new GenericSwitch('switch-generic', 'sw', 8, 0, 0);
  [server, client].forEach((device, index) => new Cable(`c${index}`).connect(device.getPorts()[0], sw.getPorts()[index]));
  const mask = new SubnetMask('255.255.255.0');
  server.getPorts()[0].configureIP(new IPAddress(SERVER), mask);
  client.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), mask);
  server.setCurrentUser('Administrator');
  client.setCurrentUser('Administrator');
  const serverShell = PowerShellSubShell.create(server).subShell;
  const clientShell = PowerShellSubShell.create(client).subShell;
  onServer = async (line) => (await serverShell.processLine(line)).output.join('\n');
  onClient = async (line) => (await clientShell.processLine(line)).output.join('\n');
  await onServer(`New-LocalUser -Name tech -Password (ConvertTo-SecureString "${PASSWORD}" -AsPlainText -Force) | Out-Null`);
  await onServer('Add-LocalGroupMember -Group Administrators -Member tech');
});

const trust = async (): Promise<void> => {
  await onClient('Start-Service WinRM');
  await onClient(`Set-Item WSMan:\\localhost\\Client\\TrustedHosts -Value "${SERVER}" -Force`);
};
const fullToken = (): Promise<string> =>
  onServer('New-ItemProperty -Path HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System -Name LocalAccountTokenFilterPolicy -Value 1 -PropertyType DWord -Force | Out-Null');
const openSession = async (): Promise<void> => {
  await trust();
  await fullToken();
  await onClient(`$s = New-PSSession -ComputerName ${SERVER} ${CREDENTIAL}`);
};

describe('PowerShell remoting end to end', () => {
  it('WITNESS: the two machines reach each other', async () => {
    expect(await onClient(`ping ${SERVER}`)).toMatch(/Reply from 10\.0\.0\.1/);
  });

  it('a server listens on 5985 out of the box, a workstation does not', async () => {
    expect(await onServer('netstat -an | Select-String ":5985 "')).toContain('LISTENING');
    expect(await onClient('netstat -an | Select-String ":5985 "')).not.toContain('LISTENING');
  });

  it('refuses an untrusted host before any logon reaches the server', async () => {
    const before = await onServer('(Get-WinEvent -FilterHashtable @{LogName="Security"; Id=4624} | Measure-Object).Count');
    expect(await onClient(`Invoke-Command -ComputerName ${SERVER} ${CREDENTIAL} { hostname }`)).toContain('The WinRM client cannot process the request.');
    expect(await onServer('(Get-WinEvent -FilterHashtable @{LogName="Security"; Id=4624} | Measure-Object).Count')).toBe(before);
  });

  it('refuses a filtered local administrator and journals 169 then 192', async () => {
    await trust();
    expect(await onClient(`Invoke-Command -ComputerName ${SERVER} ${CREDENTIAL} { hostname }`)).toContain('Access is denied.');
    const ids = await onServer('(Get-WinEvent -LogName Microsoft-Windows-WinRM/Operational -MaxEvents 2).Id -join ","');
    expect(ids).toContain('192,169');
  });

  it('admits the same administrator once LocalAccountTokenFilterPolicy is set', async () => {
    await openSession();
    expect((await onClient('Invoke-Command -Session $s { hostname }')).trim()).toBe('SRV');
  });

  it('a session keeps its variables, $using: carries a local one', async () => {
    await openSession();
    await onClient('$n = 40');
    await onClient('Invoke-Command -Session $s { $x = $using:n + 2 }');
    expect((await onClient('Invoke-Command -Session $s { $x }')).trim()).toBe('42');
  });

  it('objects come back typed as deserialized, with the computer they come from', async () => {
    await openSession();
    expect(await onClient('Invoke-Command -Session $s { Get-Service WinRM } | Get-Member')).toContain('TypeName: Deserialized.System.ServiceProcess.ServiceController');
    expect(await onServer('Get-Service WinRM | Get-Member')).toContain('TypeName: System.ServiceProcess.ServiceController');
    expect((await onClient('(Invoke-Command -Session $s { Get-Service WinRM }).PSComputerName')).trim()).toBe(SERVER);
  });

  it('refuses a null entry among the sessions instead of taking them for names', async () => {
    await openSession();
    expect(await onClient('Invoke-Command -Session $s,$missing { hostname }')).toContain("Cannot validate argument on parameter 'Session'. The argument is null, empty");
  });

  it('Copy-Item crosses the session both ways', async () => {
    await openSession();
    await onClient('Set-Content C:\\Users\\Public\\a.txt "from the client"');
    await onClient('Copy-Item -ToSession $s C:\\Users\\Public\\a.txt C:\\Users\\Public\\b.txt');
    expect((await onServer('Get-Content C:\\Users\\Public\\b.txt')).trim()).toBe('from the client');
    await onServer('Set-Content C:\\Users\\Public\\c.txt "from the server"');
    await onClient('Copy-Item -FromSession $s C:\\Users\\Public\\c.txt C:\\Users\\Public\\d.txt');
    expect((await onClient('Get-Content C:\\Users\\Public\\d.txt')).trim()).toBe('from the server');
  });

  it('HTTPS replaces TrustedHosts only once the exported certificate is trusted', async () => {
    await fullToken();
    await onClient('Start-Service WinRM');
    await onServer('$c = New-SelfSignedCertificate -DnsName SRV -CertStoreLocation Cert:\\LocalMachine\\My');
    await onServer('New-Item -Path WSMan:\\localhost\\Listener -Transport HTTPS -Address * -CertificateThumbPrint $c.Thumbprint -Force | Out-Null');
    await onClient(`Add-Content C:\\Windows\\System32\\drivers\\etc\\hosts "${SERVER} SRV"`);
    const over = `Invoke-Command -ComputerName SRV -UseSSL ${CREDENTIAL} { hostname }`;
    expect(await onClient(over)).toContain('failed with the following error message');
    expect(await onServer('Export-Certificate -Cert $c -FilePath C:\\Users\\Public\\srv.cer')).toContain('srv.cer');
    const pem = await onServer('Get-Content C:\\Users\\Public\\srv.cer -Raw');
    await onClient(`Set-Content C:\\Users\\Public\\srv.cer @'\n${pem.trim()}\n'@`);
    expect(await onClient('Import-Certificate -FilePath C:\\Users\\Public\\srv.cer -CertStoreLocation Cert:\\LocalMachine\\Root')).toMatch(/^[0-9A-F]{40}\s+CN=SRV/m);
    expect((await onClient(over)).trim()).toBe('SRV');
  });

  it('winrm takes Listener?Address=*+Transport=HTTP as one argument and closes 5985', async () => {
    expect(await onServer('netstat -an | Select-String ":5985 "')).toContain('LISTENING');
    await onServer('winrm delete winrm/config/Listener?Address=*+Transport=HTTP');
    expect(await onServer('netstat -an | Select-String ":5985 "')).not.toContain('LISTENING');
  });

  it('Get-LocalGroupMember qualifies the names with the machine', async () => {
    expect(await onServer('(Get-LocalGroupMember Administrators).Name')).toBe('SRV\\Administrator\nSRV\\tech');
  });

  it('objects emitted before a continue stay objects', async () => {
    expect((await onServer('$r = foreach ($i in 1..3) { [pscustomobject]@{N=$i}; continue }; ($r | Measure-Object N -Sum).Sum')).trim()).toBe('6');
  });
});
