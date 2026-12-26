/**
 * Probe - a bash that exits ends its session, whatever made it exit.
 *
 * Authority: bash 5.2.15 (sources.debian.org), builtins/exit.def (exit_builtin, logout_builtin, exit_or_logout, bash_logout),
 * builtins/common.c (get_exitstat, no_args), sig.c (SIGTERM and SIGQUIT ignored by an interactive shell), execute_cmd.c (a subshell
 * is neither login nor interactive), trap.c (run_exit_trap).
 *
 * Measured before: only the literal words `exit` and `logout` closed a terminal or an SSH shell; `exit 3`, `true; exit`, a function
 * that exits and a successful `exec` left the prompt open; an EXIT trap fired after every line and was then forgotten; `$?` after
 * `exit 5` in a `sudo su` stayed in the root shell; telnetd ran each line in a new place, so `cd` was lost.
 *
 * Discrimination (git stash of src outside this file): 26 of 39 cases fall. The ones that pass either way:
 * the WITNESS; the six lines that must not end the shell (`(exit 3)`, a pipeline, a substitution, a failed exec, SIGTERM, SIGINT);
 * `exit after a failure` and `a command run by su -c` in the su shell, `ssh host command`, and `exit -1`, `exit 256`, `exit 3x` in
 * `bash -c` (non-regression: these were already right, the last three through another writing of the same rule).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask, MACAddress, resetCounters } from '@/network/core/types';
import { Logger } from '@/network/core/Logger';
import { getDefaultEventBus } from '@/events/EventBus';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { TerminalManager } from '@/terminal/sessions/TerminalManager';
import type { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';
import { TelnetClientSession, type TelnetClientTransport } from '@/network/protocols/telnet/TelnetClientSession';
import { stripAnsi } from '@/terminal/core/OutputFormatter';

const SERVER = '10.0.0.10';
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 60));
const key = (name: string, ctrlKey = false) => ({ key: name, ctrlKey, altKey: false, metaKey: false, shiftKey: false });

class Desk {
  closed = 0;

  constructor(readonly terminal: LinuxTerminalSession) {
    (terminal as unknown as { _onRequestClose: () => void })._onRequestClose = () => { this.closed++; };
  }

  async type(line: string): Promise<string[]> {
    const from = this.terminal.lines.length;
    this.terminal.setInput(line);
    (this.terminal as unknown as { setInputBuf(text: string): void }).setInputBuf(line);
    this.terminal.handleKey(key('Enter'));
    await settle();
    return this.terminal.lines.slice(from + 1).map((entry) => entry.text);
  }

  async password(value: string): Promise<void> {
    this.terminal.setPasswordBuf(value);
    this.terminal.handleKey(key('Enter'));
    await new Promise((resolve) => setTimeout(resolve, 400));
  }

  async endOfFile(): Promise<void> {
    this.terminal.handleKey(key('d', true));
    await settle();
  }

  async ssh(): Promise<void> {
    await this.type(`ssh -o StrictHostKeyChecking=no bob@${SERVER}`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    await this.password('pw');
  }
}

let pc: LinuxPC;
let server: LinuxServer;
let desk: Desk;
let deskOn: (machine: LinuxPC | LinuxServer) => Desk;

beforeEach(() => {
  resetCounters(); MACAddress.resetCounter(); Logger.reset(); EquipmentRegistry.resetInstance();
  const bus = getDefaultEventBus();
  pc = new LinuxPC('linux-pc', 'pc1', 0, 0);
  server = new LinuxServer('linux-server', 'srv1', 0, 0);
  new Cable('c').connect(pc.getPorts()[0], server.getPorts()[0]);
  const mask = new SubnetMask('255.255.255.0');
  pc.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), mask);
  server.getPorts()[0].configureIP(new IPAddress(SERVER), mask);
  const users = (server as unknown as { executor: { userMgr: { useradd(user: string, options: object): void; setPassword(user: string, password: string): void } } }).executor.userMgr;
  users.useradd('bob', { m: true, s: '/bin/bash' });
  users.setPassword('bob', 'pw');
  const manager = new TerminalManager(bus);
  deskOn = (machine) => new Desk(manager.getSession(manager.openTerminal(machine)!) as LinuxTerminalSession);
  desk = deskOn(pc);
});

describe('a terminal shell that exits closes the terminal', () => {
  beforeEach(() => { desk = deskOn(server); });

  it('WITNESS: an ordinary command leaves it open', async () => {
    expect(await desk.type('echo here')).toEqual(['here']);
    expect(desk.closed).toBe(0);
  });

  it.each(['exit 3', 'true; exit; echo no', 'exit abc', 'f() { exit 4; }; f', 'exec true', 'set -e; false', 'kill -9 $$'])('%s', async (line) => {
    expect(await desk.type(line)).not.toContain('no');
    expect(desk.closed).toBe(1);
  });

  it('a login shell says logout', async () => {
    expect(await desk.type('exit')).toEqual(['logout']);
    expect(desk.closed).toBe(1);
  });

  it('Ctrl-D is exit', async () => {
    await desk.endOfFile();
    expect(desk.closed).toBe(1);
    expect(desk.terminal.lines.at(-1)?.text).toBe('logout');
  });

  it.each(['(exit 3)', 'exit 3 | cat', 'x=$(exit 3)', 'exec nosuch', 'kill -TERM $$', 'kill -INT $$'])('%s does not end the shell', async (line) => {
    await desk.type(line);
    expect(desk.closed).toBe(0);
    expect(await desk.type('echo here')).toEqual(['here']);
  });

  it('too many arguments abandon the line, not the shell', async () => {
    expect(await desk.type('exit 1 2; echo no')).toEqual(['logout', '-bash: exit: too many arguments']);
    expect(await desk.type('echo $?')).toEqual(['1']);
    expect(desk.closed).toBe(0);
  });

  it('an EXIT trap waits for the exit', async () => {
    expect(await desk.type('trap "echo bye" EXIT')).toEqual([]);
    expect(await desk.type('echo one')).toEqual(['one']);
    expect(await desk.type('trap -p EXIT')).toEqual(["trap -- 'echo bye' EXIT"]);
    expect(await desk.type('exit')).toEqual(['logout', 'bye']);
  });

  it('~/.bash_logout runs in a login shell', async () => {
    await desk.type('echo "echo farewell" > ~/.bash_logout');
    expect(await desk.type('exit')).toEqual(['logout', 'farewell']);
  });

  it('stopped jobs hold it once', async () => {
    await desk.type('sleep 100 &');
    await desk.type('kill -STOP $!');
    expect(await desk.type('exit')).toEqual(['logout', 'There are stopped jobs.', '', '[1]+  Stopped                 sleep 100']);
    expect(desk.closed).toBe(0);
    await desk.type('exit');
    expect(desk.closed).toBe(1);
  });

  it('running jobs hold it only with checkjobs', async () => {
    await desk.type('sleep 100 &');
    await desk.type('shopt -s checkjobs');
    expect((await desk.type('exit')).slice(0, 2)).toEqual(['logout', 'There are running jobs.']);
    expect(desk.closed).toBe(0);
  });
});

describe('a su shell gives its caller back, with its status', () => {
  beforeEach(async () => { await desk.type('sudo su'); await desk.password('admin'); });

  it('exit 5', async () => {
    expect(await desk.type('exit 5')).toEqual(['exit']);
    expect(await desk.type('echo $? $USER')).toEqual(['5 user']);
    expect(desk.closed).toBe(0);
  });

  it('exit after a failure', async () => {
    await desk.type('false');
    await desk.type('exit');
    expect(await desk.type('echo $?')).toEqual(['1']);
  });

  it('logout is refused outside a login shell', async () => {
    expect(await desk.type('logout')).toEqual(["bash: logout: not login shell: use `exit'"]);
    expect(await desk.type('whoami')).toEqual(['root']);
  });

  it('its traps are its own', async () => {
    await desk.type('trap "echo inner" EXIT');
    expect(await desk.type('exit')).toEqual(['exit', 'inner']);
    expect(await desk.type('exit')).toEqual(['exit']);
  });

  it('a command run by su -c does not leave it', async () => {
    await desk.type("su user -c 'exit 6'");
    expect(await desk.type('echo $?; whoami')).toEqual(['6', 'root']);
  });
});

describe('over the network', () => {
  it('ssh: exit 7 closes the connection and is the status of ssh', async () => {
    await desk.ssh();
    expect(await desk.type('hostname')).toEqual(['srv1']);
    expect(await desk.type('true; exit 7')).toEqual(['logout', `Connection to ${SERVER} closed.`]);
    expect(await desk.type('echo $?; hostname')).toEqual(['7', 'pc1']);
  });

  it('ssh: Ctrl-D leaves the remote su before the connection', async () => {
    await desk.ssh();
    await desk.type('su bob');
    await desk.password('pw');
    await desk.endOfFile();
    expect(await desk.type('hostname')).toEqual(['srv1']);
    await desk.endOfFile();
    expect(await desk.type('hostname')).toEqual(['pc1']);
  });

  it('NON-REGRESSION: ssh host command keeps a non-interactive shell', async () => {
    expect(await pc.executeCommand(`sshpass -p pw ssh -o StrictHostKeyChecking=no bob@${SERVER} 'trap "echo bye" EXIT; echo hi; exit 4'; echo rc=$?`))
      .toMatch(/hi\nbye\nrc=4$/);
  });

  it('telnet: one shell for the whole session', async () => {
    await server.executeCommand('systemctl start telnet');
    const socket = await (pc as unknown as { tcpConnect(host: string, port: number): Promise<TelnetClientTransport> }).tcpConnect(SERVER, 23);
    const session = new TelnetClientSession(socket);
    const say = async (line: string): Promise<string> => { session.drain(); session.send(line); await settle(); return session.drain(); };
    await settle();
    await say('bob');
    await say('pw');
    await say('cd /etc; mark=kept');
    expect(stripAnsi(await say('pwd; echo $mark'))).toMatch(/\/etc\s+kept\s+bob@srv1:\/etc\$ $/);
    expect(await say('true; exit 2')).toMatch(/logout/);
    expect(await say('echo again')).not.toMatch(/again/);
  });
});

describe('the exit builtin reads its argument like get_exitstat', () => {
  it.each([
    ['exit -- 3', 'rc=3'], ['exit -1', 'rc=255'], ['exit 256', 'rc=0'],
    ['exit 3x', 'bash: line 1: exit: 3x: numeric argument required\nrc=2'],
    ['exit --help | head -1', 'exit: exit [n]\nrc=0'],
    ['logout', "bash: line 1: logout: not login shell: use `exit'\nrc=1"],
    ['trap "false; exit" EXIT; exit 5', 'rc=5'],
    ['f() { return 3x; }; f', 'environment: line 1: return: 3x: numeric argument required\nrc=2'],
    ['trap "echo bye" EXIT; kill -9 $$', 'Killed\nrc=137'],
  ])('bash -c %s', async (script, expected) => {
    expect(await pc.executeCommand(`bash -c '${script}'; echo rc=$?`)).toBe(expected);
  });
});
