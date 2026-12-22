/**
 * Probe — `xfreerdp` on a Linux desktop, against the RDP server of a Windows machine, over the cable.
 *
 * Measured before the change: `xfreerdp: command not found`, no DISPLAY in a desktop session, and a `SRV1\alice` typed to the
 * RDP server was an unknown account.
 *
 * Authority: FreeRDP 2.6.1 (the version of Ubuntu 22.04's freerdp2-x11): client/common/cmdline.c and cmdline.h (options, help),
 * winpr/libwinpr/utils/cmdline.c (parser and its errors), client/X11/xf_client.c (display, exit statuses), client/common/client.c
 * (certificate dialogue), libfreerdp/crypto/crypto.c (known_hosts2, warnings), libfreerdp/core/nla.c, nego.c, errinfo.c and
 * winpr/libwinpr/utils/wlog/Layout.c (log lines).
 *
 * Discrimination: the 12 cases fail without the command.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { Cable } from '@/network/hardware/Cable';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';
import { reinstallDefaultShells } from '@/shell';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';

const SERVER = '192.168.95.10';
const PASSWORD = 'Bureau-Distant-2024!';

async function buildLab() {
  const server = new WindowsServer('SRV1');
  const desktop = new LinuxPC('linux-pc', 'PIRATE');
  const headless = new LinuxServer('linux-server', 'LX');
  const sw = new CiscoSwitch('switch-cisco', 'SW1');
  [server, desktop, headless].forEach((device, index) => {
    new Cable(`c${index}`).connect(device.getPorts()[0], sw.getPort(`FastEthernet0/${index + 1}`)!);
    device.getPorts()[0].configureIP(new IPAddress(`192.168.95.${10 + index}`), new SubnetMask('255.255.255.0'));
  });
  server.setCurrentUser('Administrator');
  const shell = PowerShellSubShell.create(server as never).subShell;
  const srv = async (line: string): Promise<string> => (await shell.processLine(line)).output.join('\n');
  await srv('Set-ItemProperty -Path "HKLM:\\System\\CurrentControlSet\\Control\\Terminal Server" -Name fDenyTSConnections -Value 0');
  await srv(`net user alice ${PASSWORD}`);
  await srv(`net user bob ${PASSWORD}`);
  await srv('net localgroup "Remote Desktop Users" alice /add');
  const run = async (line: string, machine: LinuxPC | LinuxServer = desktop): Promise<{ text: string; status: string }> => {
    const text = (await machine.executeCommand(line)).replace(/^\[\d\d:\d\d:\d\d:\d{3}\] \[\d+:\d+\] /gm, '');
    return { text, status: await machine.executeCommand('echo $?') };
  };
  const logons = (account: string): string[] => (server.eventLog.getEntriesStructured('Security', { newest: 200 }) ?? [])
    .filter((entry) => [4624, 4625].includes(entry.eventId) && entry.data?.TargetUserName === account)
    .map((entry) => `${entry.eventId} ${entry.data?.LogonType}`).reverse();
  return { desktop, headless, srv, run, logons };
}

const key = { key: 'Enter', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false };
const pause = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 300); });

describe('xfreerdp 2.6.1', () => {
  beforeEach(() => {
    restoreProductionDefaults();
    reinstallDefaultShells();
  });

  it('needs a display, which a desktop session has and a server has not', async () => {
    const { headless, run } = await buildLab();
    expect((await run('echo $DISPLAY')).text).toBe(':0');
    expect(await run('xfreerdp /version')).toEqual({ text: 'This is FreeRDP version 2.6.1 (2.6.1)', status: '0' });
    const refused = await run(`xfreerdp /v:${SERVER}`, headless);
    expect(refused.text).toBe('[ERROR][com.freerdp.client.x11] - failed to open display: \n'
      + '[ERROR][com.freerdp.client.x11] - Please check that the $DISPLAY environment variable is properly set.');
    expect(refused.status).toBe('1');
  });

  it('prints the help without argument, and a parse error before the help', async () => {
    const { run } = await buildLab();
    const help = await run('xfreerdp');
    expect(help.status).toBe('0');
    expect(help.text).toContain('Usage: xfreerdp [file] [options] [/v:<server>[:port]]');
    expect(help.text).toContain('    +auth-only                        Enable Authenticate only');
    const unknown = await run(`xfreerdp /v:${SERVER} /zorglub`);
    expect(unknown.text).toMatch(/^\[ERROR\]\[com\.winpr\.commandline\] - Failed at index 2 \[\/zorglub\]: Unexpected keyword\n/);
    expect(unknown.status).toBe('23');
  });

  it('a wrong password and an unknown account get the same refusal, logged 4625 type 3', async () => {
    const { run, logons } = await buildLab();
    const wrong = await run(`xfreerdp /v:${SERVER} /u:alice /p:faux /cert:ignore`);
    expect(wrong.text).toBe([
      '[WARN][com.freerdp.core.nla] - SPNEGO received NTSTATUS: STATUS_LOGON_FAILURE [0xC000006D] from server',
      '[ERROR][com.freerdp.core] - nla_recv_pdu:freerdp_set_last_error_ex ERRCONNECT_LOGON_FAILURE [0x00020014]',
      '[ERROR][com.freerdp.core.rdp] - rdp_recv_callback: CONNECTION_STATE_NLA - nla_recv_pdu() fail',
      '[ERROR][com.freerdp.core.transport] - transport_check_fds: transport->ReceiveCallback() - -1',
    ].join('\n'));
    expect(wrong.status).toBe('134');
    expect((await run(`xfreerdp /v:${SERVER} /u:fantome /p:faux /cert:ignore`)).text).toBe(wrong.text);
    expect(logons('alice')).toEqual(['4625 3']);
    expect(logons('fantome')).toEqual(['4625 3']);
  });

  it('the lockout policy answers a brute force: the right password no longer helps', async () => {
    const { srv, run } = await buildLab();
    await srv('net accounts /lockoutthreshold:3');
    for (let attempt = 0; attempt < 3; attempt++) await run(`xfreerdp /v:${SERVER} /u:alice /p:essai${attempt} /cert:ignore`);
    const locked = await run(`xfreerdp /v:${SERVER} /u:alice /p:${PASSWORD} /cert:ignore`);
    expect(locked.text).toContain('STATUS_ACCOUNT_LOCKED_OUT [0xC0000234]');
    expect(locked.status).toBe('135');
  });

  it('+auth-only checks a password and a local qualifier names the server', async () => {
    const { run, logons } = await buildLab();
    const checked = await run(`xfreerdp /v:${SERVER} '/u:SRV1\\alice' /p:${PASSWORD} /cert:ignore +auth-only`);
    expect(checked.text).toContain('[ERROR][com.freerdp.core] - Authentication only, exit status 0');
    expect(checked.status).toBe('0');
    expect(logons('alice')).toEqual(['4624 3', '4624 10']);
  });

  it('a valid account outside Remote Desktop Users passes NLA and is refused the session', async () => {
    const { run } = await buildLab();
    const refused = await run(`xfreerdp /v:${SERVER} /u:bob /p:${PASSWORD} /cert:ignore`);
    expect(refused.text).toContain('ERRINFO_SERVER_INSUFFICIENT_PRIVILEGES (0x00000009):The user cannot connect to the server due to insufficient access privileges.');
    expect(refused.status).toBe('9');
  });

  it('asks about a self-signed certificate, remembers the answer Y and says when it changed', async () => {
    const { desktop, run } = await buildLab();
    const connect = `xfreerdp /v:${SERVER} /u:alice /p:${PASSWORD}`;
    const unanswered = await run(connect);
    expect(unanswered.text).toContain(`Certificate details for ${SERVER}:3389 (RDP-Server):\n\tCommon Name: SRV1\n\tSubject:     CN = SRV1`);
    expect(unanswered.text).toContain('ERRCONNECT_CONNECT_CANCELLED [0x0002000B]');
    expect(unanswered.status).toBe('145');
    expect((await run(`echo Y | ${connect}`)).status).toBe('0');
    const store = await desktop.executeCommand('cat ~/.config/freerdp/known_hosts2');
    expect(store).toMatch(/^192\.168\.95\.10 3389 [0-9a-f]{2}(:[0-9a-f]{2}){31} Q04gPSBTUlYx Q04gPSBTUlYx$/);
    const known = await run(connect);
    expect(known.status).toBe('0');
    expect(known.text).not.toContain('Do you trust');
    await desktop.executeCommand('sed -i "s/3389 ../3389 zz/" ~/.config/freerdp/known_hosts2');
    expect((await run(connect)).text).toContain(`!!!Certificate for ${SERVER}:3389 (RDP-Server) has changed!!!`);
  });

  it('a server that requires NLA turns away a client restricted to RDP security', async () => {
    const { run } = await buildLab();
    const refused = await run(`xfreerdp /v:${SERVER} /u:alice /p:${PASSWORD} /sec:rdp`);
    expect(refused.text).toContain('[WARN][com.freerdp.core.nego] - Error: HYBRID_REQUIRED_BY_SERVER');
    expect(refused.status).toBe('133');
  });

  it('distinguishes a host that does not answer from a name that does not exist', async () => {
    const { run } = await buildLab();
    expect((await run('xfreerdp /v:192.168.95.99 /u:a /p:b')).status).toBe('141');
    expect((await run('xfreerdp /v:zorglub /u:a /p:b')).status).toBe('140');
    expect((await run(`xfreerdp /v:${SERVER}:3390 /u:a /p:b`)).status).toBe('141');
  });

  it('reads the password from the terminal, or from its input with /from-stdin', async () => {
    const { run } = await buildLab();
    const missing = await run(`xfreerdp /v:${SERVER} /u:alice /cert:ignore`);
    expect(missing.text).toContain('ERRCONNECT_NO_OR_MISSING_CREDENTIALS [0x0002001B]');
    expect(missing.status).toBe('159');
    expect((await run(`echo ${PASSWORD} | xfreerdp /from-stdin /v:${SERVER} /u:alice /cert:ignore`)).status).toBe('0');
  });

  it('in a terminal, asks the password then shows the remote desktop until the user signs out', async () => {
    const { desktop } = await buildLab();
    const session = new LinuxTerminalSession('t', desktop);
    const type = async (line: string): Promise<string> => {
      const before = session.lines.length;
      if (session.currentInputMode.type === 'password') session.setPasswordBuf(line);
      else if (session.getPrompt().startsWith('PS ')) session.setInputBuf(line);
      else session.setInput(line);
      session.handleKey(key);
      await pause();
      return session.lines.slice(before).map((shown) => shown.text).join('\n');
    };
    await type(`xfreerdp /v:${SERVER} /u:alice /cert:ignore`);
    expect(session.currentInputMode.type).toBe('password');
    await type(PASSWORD);
    expect(session.getPrompt()).toContain('PS C:\\Users\\alice>');
    expect(await type('hostname')).toContain('SRV1');
    expect(await type('logoff')).toContain('ERRINFO_LOGOFF_BY_USER (0x0000000C):The disconnection was initiated by the user logging off');
    expect(session.getPrompt()).toContain('user@PIRATE');
    expect(await type('echo $?')).toContain('12');
  });

  it('an ssh session on the desktop has no display', async () => {
    const { headless } = await buildLab();
    const shown = await headless.executeCommand('sshpass -p admin ssh -o StrictHostKeyChecking=no user@192.168.95.11 "echo [$DISPLAY]; printenv DISPLAY; echo end"');
    expect(shown).toContain('end');
    expect(shown).not.toContain(':0');
  });
});
