/**
 * `ssh -t host cmd` typed in PowerShell, cmd or a nested bash: the remote program asks, the local terminal answers.
 *
 * The launcher of nested shells opened its exec channel without a terminal: `su` found nobody at the keyboard and
 * answered "su: Permission denied" at once. Seen through the Linux security book, chapter 29.
 *
 * Source: OpenSSH 8.9p1 ssh(1), option -t ("Force pseudo-terminal allocation").
 *
 * Discrimination (git stash of the sources): 2 of the 4 cases fall before the change. Pass either way: the two WITNESSES
 * (no question without -t, one step for a command that asks nothing).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { Cable } from '@/network/hardware/Cable';
import { NestedSshLogin, type NestedSshLaunch } from '@/shell/NestedSshLogin';

let windows: WindowsPC;
let server: LinuxServer;

beforeEach(async () => {
  windows = new WindowsPC('windows-pc', 'W', 0, 0);
  server = new LinuxServer('linux-server', 'S', 0, 0);
  windows.powerOn();
  server.powerOn();
  new Cable('a').connect(windows.getPort('eth0')!, server.getPort('eth0')!);
  await server.executeCommand('ifconfig eth0 10.0.0.2');
  await windows.executeCommand('netsh interface ip set address "Ethernet0" static 10.0.0.3 255.0.0.0');
  await server.executeCommand('useradd -m -s /bin/bash bob; echo bob:Moka-12-chats | chpasswd; useradd -m -s /bin/bash ana; echo ana:Autre-34-chats | chpasswd');
});

async function dialogue(line: string, answers: string[]): Promise<{ prompts: string[]; output: string }> {
  const login = new NestedSshLogin();
  const prompts: string[] = [];
  const output: string[] = [];
  let step: NestedSshLaunch | null = await login.launch(line, { defaultUser: 'User', sourceDevice: windows });
  while (step !== null) {
    output.push(...step.output);
    if (step.pendingInput === undefined) break;
    prompts.push(step.pendingInput.promptText);
    step = await login.answer(answers.shift() ?? '');
  }
  return { prompts, output: output.join('\n') };
}

const SU = 'ssh -o StrictHostKeyChecking=no -t bob@10.0.0.2 "su - ana -c id"';

describe('ssh -t from a nested shell', () => {
  it('shows the question of su and hands it the answer', async () => {
    const { prompts, output } = await dialogue(SU, ['Moka-12-chats', 'Autre-34-chats']);
    expect(prompts).toEqual(["bob@10.0.0.2's password: ", 'Password: ']);
    expect(output).toMatch(/uid=\d+\(ana\)/);
  });

  it('a wrong answer is refused by su, after the question', async () => {
    const { prompts, output } = await dialogue(SU, ['Moka-12-chats', 'faux']);
    expect(prompts).toHaveLength(2);
    expect(output).toContain('su: Authentication failure');
  });

  it('WITNESS: without -t nobody is asked', async () => {
    const { prompts } = await dialogue(SU.replace(' -t', ''), ['Moka-12-chats']);
    expect(prompts).toEqual(["bob@10.0.0.2's password: "]);
  });

  it('WITNESS: a command that asks nothing answers in one step', async () => {
    const { prompts, output } = await dialogue('ssh -o StrictHostKeyChecking=no -t bob@10.0.0.2 id -un', ['Moka-12-chats']);
    expect(prompts).toHaveLength(1);
    expect(output).toMatch(/^bob$/m);
  });
});
