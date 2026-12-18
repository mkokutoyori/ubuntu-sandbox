/**
 * Probe: the System log of a Windows machine carries only events whose provider and wording a manifest attests.
 *
 * Reference (rule 8): the event manifests dumped from Windows 11 24H2 (nasbench/EVTX-ETW-Resources, ETWProvidersCSVs/Internal). Microsoft-Windows-NDIS
 * and Microsoft-Windows-TCPIP declare no System-channel event for a link coming up or going down, nor for a listening socket; 5158 is a
 * Microsoft-Windows-Security-Auditing event of the Security log ("The Windows Filtering Platform has permitted a bind to a local port."), written only
 * when Filtering Platform Connection is audited. Microsoft-Windows-Time-Service 134 announces a retry in 15 minutes; Microsoft-Windows-Kernel-General 12 reads
 * "The operating system started at system time {StartTime}.".
 *
 * Measured on lab 00 of the Syslog book before the change: right after the import the System log of PC-COMPTA held "NDIS 4201 Network adapter eth0 has
 * been connected." (an invented provider and text, with the Linux name of the port), seven "Tcpip 5158 TCP listener opened on 0.0.0.0:135." (an invented
 * System event under the number of a Security audit), two identical Time-Service 134 at the same instant (the service reapplied its configuration twice),
 * and a Kernel-General 12 announcing a start at 2024-01-15T08:00:00, a date that was neither its own nor the boot's. netsh portproxy also wrote an invented "Tcpip 5159 Port proxy added".
 *
 * Discrimination (git stash push -- src/network): 6 of 8 cases fall on the base. Two pass either way: the WITNESS that the projection still journals a
 * service stopped and started (7036), and the WITNESS that an unresolvable manual peer is reported at least once (134).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

let pc: WindowsPC;
let ps: (line: string) => Promise<string>;

const count = async (filter: string): Promise<number> =>
  Number(await ps(`(Get-WinEvent -FilterHashtable @{LogName="System"; ${filter}} -ErrorAction SilentlyContinue | Measure-Object).Count`));
const messages = (filter: string): Promise<string> =>
  ps(`Get-WinEvent -FilterHashtable @{LogName="System"; ${filter}} -ErrorAction SilentlyContinue | ForEach-Object { $_.Message }`);

beforeEach(() => {
  pc = new WindowsPC('windows-pc', 'PC1', 0, 0);
  pc.setCurrentUser('Administrator');
  const shell = PowerShellSubShell.create(pc).subShell;
  ps = async (line) => (await shell.processLine(line)).output.join('\n').trim();
});

describe('what the System log writes', () => {
  it('WITNESS: stopping and starting a service writes 7036 twice', async () => {
    await ps('Stop-Service Spooler');
    await ps('Start-Service Spooler');
    expect(await count('ProviderName="Service Control Manager"; Id=7036')).toBeGreaterThanOrEqual(2);
  });

  it('plugging a cable writes no NDIS event and no "has been connected"', async () => {
    const peer = new LinuxPC('linux-pc', 'peer', 0, 0);
    new Cable('c1').connect(pc.getPorts()[0], peer.getPorts()[0]);
    expect(await ps('Get-WinEvent -LogName System | ForEach-Object { $_.ProviderName } | Select-Object -Unique')).not.toContain('NDIS');
    expect(await ps('Get-WinEvent -LogName System | ForEach-Object { $_.Message }')).not.toContain('has been connected');
  });

  it('unplugging a cable writes no "has been disconnected"', async () => {
    const peer = new LinuxPC('linux-pc', 'peer', 0, 0);
    const cable = new Cable('c1');
    cable.connect(pc.getPorts()[0], peer.getPorts()[0]);
    cable.disconnect();
    expect(await ps('Get-WinEvent -LogName System | ForEach-Object { $_.Message }')).not.toContain('has been disconnected');
  });

  it('a listening socket writes no 5158 in the System log', async () => {
    await ps('Restart-Service sshd -ErrorAction SilentlyContinue');
    expect(await count('Id=5158')).toBe(0);
    expect(await ps('Get-WinEvent -LogName System | ForEach-Object { $_.Message }')).not.toContain('TCP listener opened');
  });

  it('netsh interface portproxy writes no Tcpip event', async () => {
    await pc.executeCommand('netsh interface portproxy add v4tov4 listenport=8080 listenaddress=0.0.0.0 connectport=80 connectaddress=10.0.0.3');
    await pc.executeCommand('netsh interface portproxy delete v4tov4 listenport=8080 listenaddress=0.0.0.0');
    expect(await ps('Get-WinEvent -LogName System | ForEach-Object { $_.Message }')).not.toMatch(/Port proxy (added|removed)/);
  });
});

describe('the time service', () => {
  it('WITNESS: an unresolvable manual peer is reported', async () => {
    await pc.executeCommand('w32tm /config /manualpeerlist:nohost.invalid /syncfromflags:manual /update');
    expect(await messages('Id=134')).toContain("DNS resolution error on 'nohost.invalid'");
  });

  it('reapplying the same configuration does not report the same peer a second time at the same instant', async () => {
    await pc.executeCommand('w32tm /config /manualpeerlist:nohost.invalid /syncfromflags:manual /update');
    await pc.executeCommand('w32tm /config /update');
    expect((await messages('Id=134')).split('\n').filter((line) => line.includes("'nohost.invalid'"))).toHaveLength(1);
  });
});

describe('the operating system start', () => {
  it('Kernel-General 12 announces the instant it is dated', async () => {
    const text = await messages('ProviderName="Microsoft-Windows-Kernel-General"; Id=12');
    const stamp = /^The operating system started at system time (\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{9}Z)\.$/.exec(text)?.[1];
    expect(stamp).toBeDefined();
    const dated = await ps('Get-WinEvent -FilterHashtable @{LogName="System"; ProviderName="Microsoft-Windows-Kernel-General"; Id=12} | ForEach-Object { $_.TimeCreated.ToUniversalTime().ToString("o") }');
    expect(Math.abs(Date.parse(dated) - Date.parse(stamp ?? ''))).toBeLessThan(1000);
  });
});
