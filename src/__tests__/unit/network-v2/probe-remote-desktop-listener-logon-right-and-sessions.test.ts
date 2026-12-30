/**
 * Probe — Remote Desktop: the RDP-Tcp listener, the remote-interactive logon right, a desktop that
 * crosses the wire, and the session utilities.
 *
 * Measured before the change: `query user` answered "'user' is not a recognized query type.",
 * `qwinsta` printed its header and nothing else, `quser`, `tsdiscon` and `mstsc` were not
 * recognised, the `RDP-Tcp` key did not exist, the listener stayed open with TermService stopped, a
 * standard user outside Remote Desktop Users opened an RDP session (SeRemoteInteractiveLogonRight
 * stored, never evaluated), and no token ever carried `NT AUTHORITY\REMOTE INTERACTIVE LOGON`.
 *
 * Authorities. Registry defaults of `WinStations\RDP-Tcp` (`fEnableWinStation=1`, `PortNumber=3389`)
 * and the port change (Set-ItemProperty, then restart) from Microsoft Learn "Change the listening
 * port for Remote Desktop". The `qwinsta` and `quser` column layouts, the lower-cased user names of
 * `quser`, the idle markers and `No User exists for …` from captured consoles. `logoff` and
 * `tsdiscon` with no argument act on the current session, the console session can be neither logged
 * off nor disconnected, and another user's session needs Full Control: official_docs
 * windows-commands (logoff, tsdiscon). The refusal "Could not logoff session ID n from session x,
 * Error code 5" / "Error [5]: Access is denied." from Microsoft Learn "Log off Terminal Server
 * session users from a command prompt". The mstsc dialogs: "The connection was denied because the
 * user account is not authorized for remote login." (Microsoft Learn, access denied and user not
 * authorized RDS issues) and "Remote Desktop can't connect to the remote computer for one of these
 * reasons: …" (Microsoft Learn, Remote Desktop can't connect to the remote computer). The groups of
 * an RDP token (REMOTE INTERACTIVE LOGON S-1-5-14 and INTERACTIVE, no CONSOLE LOGON) from captured
 * `whoami /groups` output inside an RDP session. The Source Network Address of a 4625 is the address
 * of the machine the attempt came from, and its Source Port is 0 for an interactive logon: Microsoft
 * Learn, event 4625.
 *
 * Discrimination (git stash of src/network, src/shell, src/terminal, src/powershell, src/labs):
 * 12 of the 13 cases fail before the change. The one that passes either way is the witness: a member
 * of Remote Desktop Users opens a session with dialRdp, proving the lab, the listener and CredSSP
 * work before anything is refused.
 * The Session and Additional Information blocks of 4778/4779 (Microsoft Learn, event 4778) were added
 * later: run on the code of f7d7118d9, which said RDP-Tcp#0 for every connection and `-` for the
 * client, "4779 and 4778 are audited once Other Logon/Logoff Events is enabled" falls alone, 1 of 13.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { Cable } from '@/network/hardware/Cable';
import { CertificateVerifier } from '@/network/pki/CertificateVerifier';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { CmdSubShell } from '@/terminal/subshells/CmdSubShell';
import { getDefaultScheduler } from '@/events/Scheduler';
import type { IShell } from '@/shell/IShell';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';
import { concatBytes } from '@/crypto/encoding';

interface Console {
  type(line: string, typed?: string): Promise<string>;
  prompt(): string;
}

function consoleOf(device: WindowsPC): Console {
  const root = PowerShellSubShell.create(device as never).subShell;
  const children: IShell[] = [];
  const scheduler = getDefaultScheduler() as { advanceUntilSettled?: <T>(work: Promise<T>) => Promise<T> };
  return {
    prompt: () => children[children.length - 1]?.getPrompt() ?? root.getPrompt(),
    type: async (line, typed) => {
      const child = children[children.length - 1];
      device.setTypedInput(typed);
      const running = Promise.resolve(child === undefined ? root.processLine(line) : child.processLine(line));
      const result = await (scheduler.advanceUntilSettled === undefined ? running : scheduler.advanceUntilSettled(running));
      device.setTypedInput(undefined);
      if (child !== undefined && result.exit === true) { children.pop(); child.dispose(); }
      if (result.childShell !== undefined) { result.childShell.activate(); children.push(result.childShell); }
      return result.output.join('\n');
    },
  };
}

async function buildLab() {
  const server = new WindowsServer('SRV1');
  const client = new WindowsPC('windows-pc', 'PC1');
  const sw = new CiscoSwitch('switch-cisco', 'SW1');
  new Cable('c1').connect(server.getPorts()[0], sw.getPort('FastEthernet0/1')!);
  new Cable('c2').connect(client.getPorts()[0], sw.getPort('FastEthernet0/2')!);
  const mask = new SubnetMask('255.255.255.0');
  server.getPorts()[0].configureIP(new IPAddress('192.168.95.10'), mask);
  client.getPorts()[0].configureIP(new IPAddress('192.168.95.20'), mask);
  server.setCurrentUser('Administrator');
  client.setCurrentUser('Administrator');
  const srv = consoleOf(server);
  const pc = consoleOf(client);
  await srv.type('Set-ItemProperty -Path "HKLM:\\System\\CurrentControlSet\\Control\\Terminal Server" -Name fDenyTSConnections -Value 0');
  await srv.type('net user alice Bureau-Distant-2024!');
  return { server, client, srv, pc };
}

const ALICE = 'alice\nBureau-Distant-2024!';

describe('Remote Desktop: listener, logon right, desktop on the wire, session utilities', () => {
  beforeEach(() => restoreProductionDefaults());

  it('stopping TermService closes the RDP listener', async () => {
    const { srv } = await buildLab();
    expect(await srv.type('netstat -an')).toMatch(/0\.0\.0\.0:3389\s+0\.0\.0\.0:0\s+LISTENING/);
    await srv.type('Stop-Service TermService -Force');
    expect(await srv.type('netstat -an')).not.toMatch(/:3389\s/);
  });

  it('PortNumber is read when the listener starts, not when the value is written', async () => {
    const { srv } = await buildLab();
    await srv.type('Set-ItemProperty -Path "HKLM:\\System\\CurrentControlSet\\Control\\Terminal Server\\WinStations\\RDP-Tcp" -Name PortNumber -Value 3390');
    expect(await srv.type('netstat -an')).toMatch(/0\.0\.0\.0:3389\s+0\.0\.0\.0:0\s+LISTENING/);
    await srv.type('Restart-Service TermService -Force');
    const after = await srv.type('netstat -an');
    expect(after).toMatch(/0\.0\.0\.0:3390\s+0\.0\.0\.0:0\s+LISTENING/);
    expect(after).not.toMatch(/0\.0\.0\.0:3389\s/);
  });

  it('witness: a member of Remote Desktop Users opens a session', async () => {
    const { server, client, srv } = await buildLab();
    await srv.type('net localgroup "Remote Desktop Users" alice /add');
    const verifier = new CertificateVerifier({ trustAnchors: [server.getRdpTlsCertificate()] });
    expect(client.dialRdp('192.168.95.10', 'alice', 'Bureau-Distant-2024!', verifier).ok).toBe(true);
  });

  it('a standard user outside Remote Desktop Users is refused by SeRemoteInteractiveLogonRight', async () => {
    const { server, client, pc } = await buildLab();
    const verifier = new CertificateVerifier({ trustAnchors: [server.getRdpTlsCertificate()] });
    const dialled = client.dialRdp('192.168.95.10', 'alice', 'Bureau-Distant-2024!', verifier);
    expect(dialled.ok).toBe(false);
    expect(dialled.failure).toBe('logon-type');
    expect(await pc.type('mstsc /v:192.168.95.10', ALICE)).toMatch(
      /^Remote Desktop Connection\nThe connection was denied because the user account is not authorized for remote login\.$/m);
  });

  it("the refusal is a 4625 of type 10 that names the client's address", async () => {
    const { pc, srv } = await buildLab();
    await pc.type('mstsc /v:192.168.95.10', ALICE);
    const message = await srv.type("(Get-WinEvent -FilterHashtable @{LogName='Security';Id=4625} -MaxEvents 1).Message");
    expect(message).toMatch(/^Logon Type:\t+10$/m);
    expect(message).toMatch(/^\tStatus:\t+0xC000015B$/m);
    expect(message).toMatch(/^\tSource Network Address:\t192\.168\.95\.20$/m);
    expect(message).toMatch(/^\tSource Port:\t+0$/m);
  });

  it('the desktop runs with a RemoteInteractive token on the server', async () => {
    const { srv, pc } = await buildLab();
    await srv.type('net localgroup "Remote Desktop Users" alice /add');
    const opened = await pc.type('mstsc /v:SRV1', ALICE);
    expect(opened).toMatch(/^PowerShell 7\.6\.0$/m);
    expect(pc.prompt()).toBe('PS C:\\Users\\alice> ');
    expect(await pc.type('hostname')).toBe('SRV1');
    const groups = await pc.type('whoami /groups');
    expect(groups).toMatch(/^NT AUTHORITY\\REMOTE INTERACTIVE LOGON\s+Well-known group S-1-5-14\s/m);
    expect(groups).toMatch(/^BUILTIN\\Remote Desktop Users\s+Alias\s+S-1-5-32-555\s/m);
    expect(groups).not.toMatch(/CONSOLE LOGON/);
  });

  it("the desktop's keystrokes cross the wire, encrypted", async () => {
    const { client, srv, pc } = await buildLab();
    await srv.type('net localgroup "Remote Desktop Users" alice /add');
    await pc.type('mstsc /v:192.168.95.10', ALICE);
    const port = client.getPorts()[0];
    const seen: string[] = [];
    const detach = port.attachTap(({ frame }) => { seen.push(new TextDecoder('latin1').decode(collectBytes(frame))); });
    const before = port.getCounters().framesOut;
    expect(await pc.type('Write-Output Get-ChildItem-marqueur')).toBe('Get-ChildItem-marqueur');
    const sent = port.getCounters().framesOut - before;
    detach();
    expect(sent).toBeGreaterThan(0);
    expect(seen.join('')).not.toContain('marqueur');
  });

  it('mstsc typed in cmd opens the same desktop as in PowerShell', async () => {
    const { client, srv } = await buildLab();
    await srv.type('net localgroup "Remote Desktop Users" alice /add');
    const cmd = CmdSubShell.create(client).subShell;
    client.setTypedInput(ALICE);
    const scheduler = getDefaultScheduler() as { advanceUntilSettled?: <T>(work: Promise<T>) => Promise<T> };
    const running = Promise.resolve(cmd.processLine('mstsc /v:192.168.95.10'));
    const launched = await (scheduler.advanceUntilSettled === undefined ? running : scheduler.advanceUntilSettled(running));
    client.setTypedInput(undefined);
    expect(launched.childShell?.getPrompt()).toBe('PS C:\\Users\\alice> ');
    expect(await srv.type('quser alice')).toMatch(/^ alice {17}rdp-tcp#0 {11}2 {2}Active/m);
    launched.childShell?.dispose();
  });

  it('qwinsta and quser render the captured layouts and mark the caller', async () => {
    const { srv, pc } = await buildLab();
    await srv.type('net localgroup "Remote Desktop Users" alice /add');
    await pc.type('mstsc /v:192.168.95.10', ALICE);
    expect(await pc.type('qwinsta')).toBe([
      ' SESSIONNAME       USERNAME                 ID  STATE   TYPE        DEVICE',
      ' services                                    0  Disc',
      ' console           Administrator             1  Active',
      '>rdp-tcp#0         alice                     2  Active  rdpwd',
      ' rdp-tcp                                 65536  Listen',
    ].join('\n'));
    const quser = (await srv.type('quser')).split('\n');
    expect(quser[0]).toBe(' USERNAME              SESSIONNAME        ID  STATE   IDLE TIME  LOGON TIME');
    expect(quser[1]).toMatch(/^>administrator {9}console {13}1 {2}Active {6}none {3}\d+\/\d+\/\d{4} \d+:\d{2} [AP]M$/);
    expect(quser[2]).toMatch(/^ alice {17}rdp-tcp#0 {11}2 {2}Active {9}\. {3}\d+\/\d+\/\d{4} \d+:\d{2} [AP]M$/);
    expect(await srv.type('quser bob')).toBe('No User exists for bob');
  });

  it('tsdiscon leaves a disconnected session that the next logon resumes as it was', async () => {
    const { srv, pc } = await buildLab();
    await srv.type('net localgroup "Remote Desktop Users" alice /add');
    await pc.type('mstsc /v:192.168.95.10', ALICE);
    await pc.type('Set-Location C:\\Windows');
    await pc.type('tsdiscon');
    expect(pc.prompt()).not.toContain('alice');
    expect(await srv.type('qwinsta')).toMatch(/^ {19}alice {21}2 {2}Disc$/m);
    expect(await pc.type('mstsc /v:192.168.95.10', ALICE)).not.toMatch(/PowerShell 7\.6\.0/);
    expect(pc.prompt()).toBe('PS C:\\Windows> ');
    expect(await srv.type('qwinsta')).toMatch(/^ rdp-tcp#1 {9}alice {21}2 {2}Active {2}rdpwd$/m);
  });

  it('the console session cannot be logged off, with the documented error', async () => {
    const { srv, pc } = await buildLab();
    await srv.type('net localgroup "Remote Desktop Users" alice /add');
    await pc.type('mstsc /v:192.168.95.10', ALICE);
    expect(await pc.type('logoff 1')).toBe('Could not logoff session ID 1 from session console, Error code 5\nError [5]: Access is denied.');
    await pc.type('logoff');
    expect(await srv.type('qwinsta')).not.toMatch(/alice/);
  });

  it('a stopped listener gives the documented "can\'t connect" dialog', async () => {
    const { srv, pc } = await buildLab();
    await srv.type('Stop-Service TermService -Force');
    expect(await pc.type('mstsc /v:192.168.95.10', ALICE)).toMatch(
      /^Remote Desktop can't connect to the remote computer for one of these reasons:$/m);
  });

  it('4779 and 4778 are audited once Other Logon/Logoff Events is enabled', async () => {
    const { srv, pc } = await buildLab();
    await srv.type('net localgroup "Remote Desktop Users" alice /add');
    await srv.type('auditpol /set /subcategory:"Other Logon/Logoff Events" /success:enable');
    await pc.type('mstsc /v:192.168.95.10', ALICE);
    await pc.type('tsdiscon');
    await pc.type('mstsc /v:192.168.95.10', ALICE);
    const ids = await srv.type('Get-WinEvent -FilterHashtable @{LogName="Security"; Id=4778,4779} | Select-Object -ExpandProperty Id');
    expect(ids.split('\n').map((line) => line.trim())).toEqual(['4778', '4779']);
    const links = await srv.type('Get-WinEvent -FilterHashtable @{LogName="Security"; Id=4778,4779} | ForEach-Object { $_.Properties[3].Value + " " + $_.Properties[4].Value + " " + $_.Properties[5].Value }');
    expect(links.split('\n').map((line) => line.trim())).toEqual(['RDP-Tcp#1 PC1 192.168.95.20', 'RDP-Tcp#0 PC1 192.168.95.20']);
  });
});

function collectBytes(value: unknown, seen = new Set<unknown>()): Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (value === null || typeof value !== 'object' || seen.has(value)) return new Uint8Array(0);
  seen.add(value);
  const parts = Object.values(value as Record<string, unknown>).map((child) => collectBytes(child, seen));
  return concatBytes(parts);
}
