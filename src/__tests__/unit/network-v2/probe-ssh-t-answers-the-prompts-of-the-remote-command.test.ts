/**
 * `ssh -t host command` gives the command a terminal: its prompts reach the
 * keyboard, and the client says the connection is closed when it ends.
 *
 * Measured before: an ssh typed in PowerShell and driven through its login
 * (NestedSshLogin, the tutorial engine) opened the exec channel without the
 * pty -t asks for, so `su - other -c ...` answered "su: Permission denied"
 * instead of asking a password. No client wrote "Connection to HOST
 * closed." after a command run on a terminal.
 *
 * Authority: OpenSSH V_8_9_P1, clientloop.c client_loop(): "if (have_pty &&
 * options.log_level >= SYSLOG_LEVEL_INFO) quit_message("Connection to %s
 * closed.", host)", written on stderr.
 *
 * Discrimination (worktree of the parent commit): 4 of 6 cases fall. Pass either way:
 * the WITNESS (without -t su still fails, there is no terminal) and "-q" (non-regression).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { NestedSshLogin } from '@/shell/NestedSshLogin';
import { WindowsTerminalSession } from '@/terminal/sessions/WindowsTerminalSession';

const SERVER_ADDRESS = '10.0.0.1';
const MASK = new SubnetMask('255.255.255.0');
const CLOSED = `Connection to ${SERVER_ADDRESS} closed.`;
const SU = `"su - bob -c 'whoami; tty'"`;
const ENTER = { key: 'Enter', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false };

describe('ssh -t runs the remote command on a terminal', () => {
  let server: LinuxServer;
  let windows: WindowsPC;
  let linux: LinuxPC;

  const drive = async (line: string, answers: string[]): Promise<string[]> => {
    const login = new NestedSshLogin();
    const shown: string[] = [];
    let step = await login.launch(line, { defaultUser: 'User', sourceDevice: windows });
    while (step !== null) {
      shown.push(...step.output);
      if (step.pendingInput === undefined) return shown;
      shown.push(step.pendingInput.promptText);
      step = await login.answer(answers.shift() ?? '');
    }
    return shown;
  };

  beforeEach(async () => {
    const sw = new CiscoSwitch('switch-cisco', 'SW', 24, 0, 0);
    server = new LinuxServer('linux-server', 'srv', 0, 0);
    windows = new WindowsPC('windows-pc', 'WIN', 0, 0);
    linux = new LinuxPC('linux-pc', 'pc', 0, 0);
    [server, windows, linux].forEach((machine, i) => {
      machine.powerOn();
      new Cable(`c${i}`).connect(machine.getPort('eth0')!, sw.getPort(`FastEthernet0/${i + 1}`)!);
      machine.configureInterface('eth0', new IPAddress(`10.0.0.${i + 1}`), MASK);
    });
    for (const user of ['alice', 'bob']) {
      await server.executeCommand(`sudo useradd -m -s /bin/bash ${user}`);
      await server.executeCommand(`echo '${user}:${user}pw' | sudo chpasswd`);
    }
  });

  it('asks the password of su through the client that logged in', async () => {
    const shown = await drive(`ssh -t -o StrictHostKeyChecking=accept-new alice@${SERVER_ADDRESS} ${SU}`, ['alicepw', 'bobpw']);
    expect(shown).toContain('Password: ');
    expect(shown.join('\n')).toMatch(/^bob\n\/dev\/pts\/\d+$/m);
    expect(shown.at(-1)).toBe(CLOSED);
  });

  it('WITNESS: without -t there is no terminal to ask on', async () => {
    const shown = await drive(`ssh -o StrictHostKeyChecking=accept-new alice@${SERVER_ADDRESS} ${SU}`, ['alicepw', 'bobpw']);
    expect(shown).not.toContain('Password: ');
    expect(shown.join('\n')).not.toMatch(/^bob$/m);
    expect(shown.join('\n')).not.toContain(CLOSED);
  });

  it('-q keeps the closing line quiet', async () => {
    const shown = await drive(`ssh -q -t -o StrictHostKeyChecking=accept-new alice@${SERVER_ADDRESS} hostname`, ['alicepw']);
    expect(shown.at(-1)).toBe('srv');
  });

  it('a Windows terminal prints the closing line under the output', async () => {
    const terminal = new WindowsTerminalSession('term', windows);
    const type = async (text: string): Promise<void> => {
      if (terminal.currentInputMode.type === 'password') terminal.setPasswordBuf(text); else terminal.setInput(text);
      terminal.handleKey(ENTER);
      for (let turn = 0; turn < 20; turn++) await new Promise((done) => setTimeout(done, 5));
    };
    await type(`ssh -t -o StrictHostKeyChecking=accept-new alice@${SERVER_ADDRESS} hostname`);
    await type('alicepw');
    const lines = terminal.lines.map((line) => line.text);
    expect(lines.indexOf(CLOSED)).toBe(lines.lastIndexOf('srv') + 1);
    expect(lines).toContain(CLOSED);
  });

  it('a Linux machine writes it on stderr, out of the pipe', async () => {
    const login = `sshpass -p alicepw ssh -o StrictHostKeyChecking=no`;
    expect(await linux.executeCommand(`${login} -t alice@${SERVER_ADDRESS} hostname`)).toMatch(new RegExp(`^srv\\r?\\n${CLOSED}$`, 'm'));
    expect((await linux.executeCommand(`${login} -tt alice@${SERVER_ADDRESS} hostname 2>/dev/null`)).trim()).toBe('srv');
    expect(await linux.executeCommand(`${login} -tt alice@${SERVER_ADDRESS} hostname | wc -l`)).toMatch(new RegExp(`(^|\\n)1(\\n|$)`));
  });

  it('cmd.exe prints it too', async () => {
    (windows as unknown as { _scenarioStdin: string })._scenarioStdin = 'alicepw\n';
    const said = await windows.executeCommand(`ssh -t -o StrictHostKeyChecking=accept-new alice@${SERVER_ADDRESS} hostname`);
    expect(said.trimEnd().split('\n').at(-1)).toBe(CLOSED);
  });
});
