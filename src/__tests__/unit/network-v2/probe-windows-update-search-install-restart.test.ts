/**
 * Windows Update end to end: WSUS catalogue, policy in the registry, WUA COM objects, restart.
 *
 * Measured before the fix: the WSUS catalogue held invented KB numbers, the client setting lived in
 * a field the registry never saw, `New-Object -ComObject` ignored its argument, and no `shutdown`,
 * `Restart-Computer` or `Stop-Computer` existed, so an update could never be installed.
 *
 * Authorities: WUA API (IUpdateSearcher::Search, "Searching, Downloading, and Installing Updates"),
 * the Windows Update error reference, Get-WsusUpdate / Approve-WsusUpdate, the WSUS client policy
 * keys, the `shutdown` page of windows-commands, Computer.cs and New-Object.cs of PowerShell v7.6.0.
 *
 * All 22 cases fall on the parent commit. Witnesses inside the lab: the server that approved nothing
 * offers nothing, a standard user is refused where the administrator is served, and the machine
 * restarted without a pending update keeps its build.
 */
import { describe, it, expect } from 'vitest';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

const WSUS = '192.168.97.10';
const CLIENT = '192.168.97.20';
const LATEST = 'KB5073457';
const POLICY = 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate';

type Run = (line: string) => Promise<string>;

function shellOf(device: WindowsPC): Run {
  const shell = PowerShellSubShell.create(device).subShell;
  return async (line) => (await shell.processLine(line)).output.join('\n');
}

function buildLan() {
  const wsus = new WindowsServer('WSUS1');
  const target = new WindowsServer('SRV1');
  const bench = new GenericSwitch('switch-generic', 'SW1');
  const mask = new SubnetMask('255.255.255.0');
  [[wsus, WSUS], [target, CLIENT]].forEach(([device, address], index) => {
    const machine = device as WindowsServer;
    new Cable(`c${index}`).connect(machine.getPorts()[0], bench.getPorts()[index]);
    machine.getPorts()[0].configureIP(new IPAddress(address as string), mask);
    machine.setCurrentUser('Administrator');
  });
  return { wsus, target, onWsus: shellOf(wsus), onTarget: shellOf(target) };
}

async function pointAtWsus(run: Run): Promise<void> {
  await run(`New-Item -Path "${POLICY}\\AU" -Force`);
  await run(`Set-ItemProperty "${POLICY}" WUServer "http://${WSUS}:8530"`);
  await run(`Set-ItemProperty "${POLICY}" WUStatusServer "http://${WSUS}:8530"`);
  await run(`Set-ItemProperty "${POLICY}\\AU" UseWUServer 1 -Type DWord`);
}

const approve = (kb: string, group = 'All Computers') =>
  `Get-WsusUpdate | Where-Object Title -match ${kb} | Approve-WsusUpdate -Action Install -TargetGroupName "${group}"`;

async function readyLan(kb = LATEST) {
  const lan = buildLan();
  await lan.onWsus('Install-WindowsFeature UpdateServices');
  await lan.onWsus(approve(kb));
  await pointAtWsus(lan.onTarget);
  return lan;
}

async function search(run: Run, criteria = 'IsInstalled=0'): Promise<string> {
  await run('$session = New-Object -ComObject Microsoft.Update.Session');
  return run(`$found = $session.CreateUpdateSearcher().Search("${criteria}")`);
}

async function installEverything(run: Run): Promise<string> {
  await search(run);
  await run('$d = $session.CreateUpdateDownloader(); $d.Updates = $found.Updates; $null = $d.Download()');
  return run('$i = $session.CreateUpdateInstaller(); $i.Updates = $found.Updates; $r = $i.Install(); "$($r.ResultCode) $($r.RebootRequired)"');
}

describe('the WSUS server', () => {
  it('publishes real cumulative updates, none of them approved', async () => {
    const { onWsus } = buildLan();
    await onWsus('Install-WindowsFeature UpdateServices');
    expect(await onWsus('(Get-WsusUpdate).Count')).toBe('11');
    expect(await onWsus('(Get-WsusUpdate -Approval Approved | Measure-Object).Count')).toBe('0');
    expect(await onWsus(`(Get-WsusUpdate | Where-Object Title -match ${LATEST}).Title`)).toContain('2026-01 Cumulative Update');
  });

  it('offers only what is approved for the group the client asks for', async () => {
    const { onWsus, onTarget } = buildLan();
    await onWsus('Install-WindowsFeature UpdateServices');
    await onWsus('$null = (Get-WsusServer).CreateComputerTargetGroup("Serveurs")');
    await pointAtWsus(onTarget);
    await search(onTarget);
    expect(await onTarget('$found.Updates.Count')).toBe('0');
    await onWsus(approve(LATEST, 'Serveurs'));
    await search(onTarget);
    expect(await onTarget('$found.Updates.Count')).toBe('0');
    await onTarget(`Set-ItemProperty "${POLICY}" TargetGroup Serveurs`);
    await onTarget(`Set-ItemProperty "${POLICY}" TargetGroupEnabled 1 -Type DWord`);
    await search(onTarget);
    expect(await onTarget('$found.Updates.Count')).toBe('1');
  });

  it('withdraws a declined update', async () => {
    const { onWsus, onTarget } = await readyLan();
    await search(onTarget);
    expect(await onTarget('$found.Updates.Count')).toBe('1');
    await onWsus(`Get-WsusUpdate | Where-Object Title -match ${LATEST} | Deny-WsusUpdate`);
    await search(onTarget);
    expect(await onTarget('$found.Updates.Count')).toBe('0');
  });

  it('knows its clients by the address of their connection', async () => {
    const { onWsus, onTarget } = await readyLan();
    await search(onTarget);
    expect(await onWsus('Get-WsusComputer | Out-String')).toMatch(new RegExp(`SRV1\\s+${CLIENT.replace(/\./g, '\\.')}`));
  });

  it('keeps approvals and groups across an export', async () => {
    const { wsus, onWsus } = await readyLan();
    await onWsus('$null = (Get-WsusServer).CreateComputerTargetGroup("Serveurs")');
    const state = JSON.parse(JSON.stringify(wsus.getWsusRole()!.exportState()));
    const other = new WindowsServer('WSUS2');
    other.setCurrentUser('Administrator');
    const run = shellOf(other);
    await run('Install-WindowsFeature UpdateServices');
    other.getWsusRole()!.restoreState(state);
    expect(await run('(Get-WsusUpdate -Approval Approved).Title')).toContain(LATEST);
    expect(await run('(Get-WsusServer).GetComputerTargetGroups().Name')).toContain('Serveurs');
  });
});

describe('the update agent', () => {
  it('downloads, installs, waits for the restart, then changes the build', async () => {
    const { onTarget } = await readyLan();
    expect(await onTarget('cmd /c ver')).toContain('20348.587');
    expect(await installEverything(onTarget)).toBe('2 True');
    expect(await onTarget('cmd /c ver')).toContain('20348.587');
    expect(await onTarget('(Get-HotFix).HotFixID')).toBe('KB5011497');
    await onTarget('Restart-Computer');
    expect(await onTarget('cmd /c ver')).toContain('20348.4648');
    expect(await onTarget('(Get-HotFix).HotFixID')).toBe(LATEST);
    expect(await onTarget('(New-Object -ComObject Microsoft.Update.SystemInfo).RebootRequired')).toBe('False');
  });

  it('writes events 44, 43 then 19 in the System log', async () => {
    const { onTarget } = await readyLan();
    await installEverything(onTarget);
    await onTarget('Restart-Computer');
    const ids = await onTarget('(Get-WinEvent -FilterHashtable @{LogName="System"; ProviderName="Microsoft-Windows-WindowsUpdateClient"} -Oldest).Id -join ","');
    expect(ids).toBe('44,43,19');
  });

  it.each([
    ['no server and no name resolution', async (run: Run) => { await run(`Set-ItemProperty "${POLICY}\\AU" UseWUServer 0 -Type DWord`); }, 'IsInstalled=0', '0x8024402C'],
    ['a disabled service', async (run: Run) => { await run('Set-Service wuauserv -StartupType Disabled'); }, 'IsInstalled=0', '0x80070422'],
    ['an unknown criterion', async () => undefined, 'Colour=1', '0x80240032'],
    ['a server that does not answer', async (run: Run) => {
      for (const name of ['WUServer', 'WUStatusServer']) await run(`Set-ItemProperty "${POLICY}" ${name} "http://192.168.97.99:8530"`);
    }, 'IsInstalled=0', '0x80072EE2'],
  ])('reports %s by its HRESULT', async (_case, prepare, criteria, hresult) => {
    const { onTarget } = await readyLan();
    await prepare(onTarget);
    expect(await search(onTarget, criteria)).toBe(`OperationStopped: Exception from HRESULT: ${hresult}`);
  });

  it('refuses a download to a standard user', async () => {
    const { target, onTarget } = await readyLan();
    await onTarget('net user zoe Zoe2026! /add');
    target.setCurrentUser('zoe');
    const zoe = shellOf(target);
    await search(zoe);
    expect(await zoe('$d = $session.CreateUpdateDownloader(); $d.Updates = $found.Updates; $d.Download()')).toContain('0x80070005');
  });

  it('installs on schedule and restarts by itself, unless told to wait for logged on users', async () => {
    const outcomes: string[] = [];
    for (const waits of [0, 1]) {
      const { target, onTarget } = await readyLan();
      for (const [name, value] of [['AUOptions', 4], ['ScheduledInstallDay', 0], ['ScheduledInstallTime', 3], ['NoAutoRebootWithLoggedOnUsers', waits]]) {
        await onTarget(`Set-ItemProperty "${POLICY}\\AU" ${name} ${value} -Type DWord`);
      }
      target.advanceTime(24 * 3_600_000);
      outcomes.push(await onTarget('cmd /c ver'));
    }
    expect(outcomes).toHaveLength(2);
    expect(outcomes[0]).toContain('20348.4648');
    expect(outcomes[1]).toContain('20348.587');
  });

  it('keeps the build of a machine restarted with nothing pending', async () => {
    const { onTarget } = buildLan();
    await onTarget('Restart-Computer');
    expect(await onTarget('cmd /c ver')).toContain('20348.587');
    expect(await onTarget('(Get-WinEvent -FilterHashtable @{LogName="System"; Id=1074}).Count')).toBe('1');
  });

  it('names a COM class that does not exist', async () => {
    const { onTarget } = buildLan();
    expect(await onTarget('New-Object -ComObject Foo.Bar')).toBe('New-Object: Cannot load COM type Foo.Bar.');
  });
});

describe('a refused policy write', () => {
  it('is an error, not an output that Out-Null could swallow', async () => {
    const { target, onTarget } = buildLan();
    await onTarget('net user zoe Zoe2026! /add');
    target.setCurrentUser('zoe');
    const zoe = shellOf(target);
    expect(await zoe(`New-Item -Path "${POLICY}\\AU" -Force | Out-Null`)).toBe('New-Item: Requested registry access is not allowed.');
    expect(await zoe(`Set-ItemProperty "${POLICY}" WUServer x | Out-Null`)).toBe(`Set-ItemProperty: Cannot find path '${POLICY}' because it does not exist.`);
  });
});

describe('restarting Windows', () => {
  it('schedules, refuses a second request and aborts', async () => {
    const { target } = buildLan();
    expect(await target.executeCommand('shutdown /r /t 60 /d p:2:18 /c "Correctif"')).toBe('');
    expect(await target.executeCommand('shutdown /r')).toBe('A system shutdown has already been scheduled.(1190)');
    expect(await target.executeCommand('shutdown /a')).toBe('');
    expect(await target.executeCommand('shutdown /a')).toBe('Unable to abort the system shutdown because no shutdown was in progress.(1116)');
  });

  it('records the reason in event 1074', async () => {
    const { target, onTarget } = buildLan();
    await target.executeCommand('shutdown /r /t 0 /d p:2:18 /c "Correctif de janvier"');
    const message = await onTarget('(Get-WinEvent -FilterHashtable @{LogName="System"; Id=1074}).Message');
    expect(message).toContain('has initiated the restart of computer SRV1 on behalf of user SRV1\\Administrator for the following reason: Operating System: Security fix (Planned)');
    expect(message).toContain('Reason Code: 0x80020012');
    expect(message).toContain('Comment: Correctif de janvier');
  });

  it('powers off and stays off', async () => {
    const { target } = buildLan();
    await target.executeCommand('shutdown /s /t 0');
    expect(target.getIsPoweredOn()).toBe(false);
  });

  it('refuses an account without SeShutdownPrivilege', async () => {
    const { target, onTarget } = buildLan();
    await onTarget('net user zoe Zoe2026! /add');
    target.setCurrentUser('zoe');
    expect(await target.executeCommand('shutdown /r /t 0')).toBe('Access is denied.(5)');
    expect(await shellOf(target)('Restart-Computer')).toContain('Access rights SeShutdownPrivilege cannot be enabled for the calling process.');
  });

  it('restarts another machine over the network and only then', async () => {
    const { target, onWsus, onTarget } = buildLan();
    for (const run of [onWsus, onTarget]) await run('net user Administrator Pass2026!');
    const before = target.getPorts()[0].getCounters().framesIn;
    expect(await onWsus(`shutdown /r /m \\\\${CLIENT} /t 600`)).toBe('');
    expect(target.getPorts()[0].getCounters().framesIn).toBeGreaterThan(before);
    expect(await onTarget('shutdown /r')).toContain('(1190)');
    expect(await onWsus(`shutdown /a /m \\\\${CLIENT}`)).toBe('');
    expect(await onWsus('shutdown /r /m \\\\192.168.97.99')).toMatch(/^192\.168\.97\.99: The entered computer name is not valid.*\(53\)$/);
  });

  it('applies -Restart after a rename', async () => {
    const { target, onTarget } = buildLan();
    expect(await onTarget('Rename-Computer -NewName SRV2')).toBe('WARNING: The changes will take effect after you restart the computer SRV1.');
    await onTarget('Rename-Computer -NewName SRV3 -Restart');
    expect(target.getHostname()).toBe('SRV3');
    expect(await onTarget('(Get-WinEvent -FilterHashtable @{LogName="System"; Id=1074}).Count')).toBe('1');
  });
});
