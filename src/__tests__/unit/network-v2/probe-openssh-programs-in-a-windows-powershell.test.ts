/*
 * ssh, ssh-keygen, ssh-add and sftp typed in the PowerShell of a Windows terminal. Measured before: PowerShell handed its line to
 * ssh without expanding $HOME, ssh-keygen and ssh-add answered their own questions with nothing, sftp never opened its prompt and
 * looked for its -b file at the root of the disk, and `$x = ssh ...` kept an empty last line. ssh-add had the same fault in cmd and
 * in a Linux terminal: a key with a passphrase could not be added.
 * Authority: ssh-keygen.c, ssh-add.c and sftp.c of OpenSSH 8.9p1; PowerShell 7 expands the arguments of a native command and reads
 * its standard output line by line.
 * Before the change 7 of the 8 cases fail. Passing either way: "ssh with the path of the key spelled out", the witness.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress, IPAddress, SubnetMask } from '@/network/core/types';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { WindowsTerminalSession } from '@/terminal/sessions/WindowsTerminalSession';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';
import type { KeyEvent, TerminalSession } from '@/terminal/sessions/TerminalSession';

const PHRASE = 'Trois chats dorment';
const KEY = '$HOME\\.ssh\\radios';

beforeEach(() => {
  resetCounters();
  MACAddress.resetCounter();
  resetDeviceCounters();
  Logger.reset();
  EquipmentRegistry.resetInstance();
});

const enter: KeyEvent = { key: 'Enter', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false };

async function type(term: TerminalSession, text: string): Promise<string> {
  const before = term.lines.length;
  if (term.currentInputMode.type === 'password') term.setPasswordBuf(text);
  else {
    term.setInput(text);
    term.setInputBuf(text);
  }
  term.handleKey(enter);
  for (let i = 0; i < 60; i++) await new Promise<void>((resolve) => { setTimeout(resolve, 5); });
  return term.lines.slice(before).map((line) => line.text).join('\n');
}

const promptOf = (term: TerminalSession): string => (term.currentInputMode as { promptText?: string }).promptText ?? '';

async function lab() {
  const win = new WindowsPC('windows-pc', 'WIN1', 0, 0);
  const pc = new LinuxPC('linux-pc', 'PC1', 0, 0);
  const server = new LinuxServer('linux-server', 'SRV', 0, 0);
  const sw = new GenericSwitch('switch-generic', 'SW');
  const mask = new SubnetMask('255.255.255.0');
  for (const [index, host] of [win, pc, server].entries()) {
    host.powerOn();
    new Cable(`c${index}`).connect(host.getPorts()[0], sw.getPorts()[index]);
    host.getPorts()[0].configureIP(new IPAddress(`10.94.0.${10 * (index + 1)}`), mask);
  }
  await server.executeCommand('useradd -m -s /bin/bash alice');
  const authorize = async (publicKey: string): Promise<void> => {
    await server.executeCommand('install -d -m 700 -o alice -g alice /home/alice/.ssh');
    await server.executeCommand(`sh -c 'echo "${publicKey.trim()}" > /home/alice/.ssh/authorized_keys; chown alice:alice /home/alice/.ssh/authorized_keys; chmod 600 /home/alice/.ssh/authorized_keys'`);
  };
  return { win, pc, server, authorize };
}

async function startAgent(win: WindowsPC): Promise<void> {
  const user = win.getCurrentUser();
  win.setCurrentUser('Administrator');
  await win.executeCommand('sc config ssh-agent start= demand');
  await win.executeCommand('net start ssh-agent');
  win.setCurrentUser(user);
}

async function powershell(win: WindowsPC): Promise<WindowsTerminalSession> {
  const term = new WindowsTerminalSession('w1', win);
  await type(term, 'powershell');
  return term;
}

async function keyWithPhrase(term: TerminalSession, passphrase: string): Promise<void> {
  await type(term, `ssh-keygen -t ed25519 -f ${KEY} -C radios@win1`);
  expect(promptOf(term)).toMatch(/^Enter passphrase \(empty for no passphrase\): ?$/);
  await type(term, passphrase);
  expect(promptOf(term)).toMatch(/^Enter same passphrase again: ?$/);
  await type(term, passphrase);
}

describe('ssh programs typed in the PowerShell of a terminal', () => {
  it('ssh-keygen asks its questions and writes where $HOME points', async () => {
    const { win } = await lab();
    const term = await powershell(win);
    await keyWithPhrase(term, PHRASE);
    expect(await type(term, `Get-Content ${KEY}.pub`)).toMatch(/^ssh-ed25519 \S+ radios@win1$/m);
  });

  it('ssh-add asks for the passphrase of the key $HOME names', async () => {
    const { win } = await lab();
    const term = await powershell(win);
    await keyWithPhrase(term, PHRASE);
    await startAgent(win);
    await type(term, `ssh-add ${KEY}`);
    expect(promptOf(term)).toMatch(/^Enter passphrase for .*radios: ?$/);
    expect(await type(term, PHRASE)).toMatch(/^Identity added: .*radios \(radios@win1\)$/m);
    expect(await type(term, 'ssh-add -l')).toMatch(/^256 SHA256:\S+ radios@win1 \(ED25519\)$/m);
  });

  it('ssh with the path of the key spelled out opens the session', async () => {
    const { win, authorize } = await lab();
    await win.executeCommand('ssh-keygen -q -t ed25519 -N "" -C radios@win1 -f C:\\Users\\User\\.ssh\\radios');
    await authorize(/ssh-ed25519 \S+ radios@win1/.exec(await win.executeCommand('type C:\\Users\\User\\.ssh\\radios.pub'))![0]);
    const term = await powershell(win);
    expect(await type(term, 'ssh -o StrictHostKeyChecking=accept-new -i C:\\Users\\User\\.ssh\\radios alice@10.94.0.30 whoami')).toMatch(/^alice$/m);
  });

  it('ssh -i $HOME\\... opens the session with that key', async () => {
    const { win, authorize } = await lab();
    const term = await powershell(win);
    await keyWithPhrase(term, '');
    await authorize(/ssh-ed25519 \S+ radios@win1/.exec(await type(term, `Get-Content ${KEY}.pub`))![0]);
    expect(await type(term, `ssh -o StrictHostKeyChecking=accept-new -i ${KEY} alice@10.94.0.30 whoami`)).toMatch(/^alice$/m);
    await type(term, `ssh -i ${KEY} alice@10.94.0.30`);
    expect(await type(term, 'whoami')).toMatch(/^alice$/m);
  });

  it('sftp opens its prompt with the key and the files of the current directory', async () => {
    const { win, authorize } = await lab();
    const term = await powershell(win);
    await keyWithPhrase(term, '');
    await authorize(/ssh-ed25519 \S+ radios@win1/.exec(await type(term, `Get-Content ${KEY}.pub`))![0]);
    await type(term, "New-Item -ItemType Directory $HOME\\envoi | Out-Null; Set-Location $HOME\\envoi; Set-Content note.txt bonjour; Set-Content lot.txt 'put note.txt','ls'");
    expect(await type(term, `sftp -o StrictHostKeyChecking=accept-new -i ${KEY} -b lot.txt alice@10.94.0.30`)).toMatch(/note\.txt/);
    await type(term, `sftp -i ${KEY} alice@10.94.0.30`);
    expect(term.getPrompt()).toMatch(/sftp>/);
    expect(await type(term, 'ls')).toMatch(/note\.txt/);
  });

  it('a value captured from ssh is still captured', async () => {
    const { win, authorize } = await lab();
    const term = await powershell(win);
    await keyWithPhrase(term, '');
    await authorize(/ssh-ed25519 \S+ radios@win1/.exec(await type(term, `Get-Content ${KEY}.pub`))![0]);
    await type(term, `$who = ssh -o StrictHostKeyChecking=accept-new -i ${KEY} alice@10.94.0.30 whoami`);
    expect(await type(term, '"[$who]"')).toMatch(/\[alice\]/);
  });
});

describe('ssh-add typed at the other prompts', () => {
  it('cmd asks for the passphrase', async () => {
    const { win } = await lab();
    const shell = await powershell(win);
    await keyWithPhrase(shell, PHRASE);
    await startAgent(win);
    const term = new WindowsTerminalSession('w2', win);
    await type(term, 'ssh-add .ssh\\radios');
    expect(promptOf(term)).toMatch(/^Enter passphrase for /);
    expect(await type(term, PHRASE)).toMatch(/^Identity added: /m);
  });

  it('a Linux terminal asks for the passphrase, again when it is wrong', async () => {
    const { pc } = await lab();
    const term = new LinuxTerminalSession('l1', pc);
    await type(term, 'ssh-keygen -t ed25519 -C camille -f ~/.ssh/id_ed25519');
    await type(term, PHRASE);
    await type(term, PHRASE);
    await type(term, 'eval "$(ssh-agent)"');
    await type(term, 'ssh-add');
    expect(promptOf(term)).toMatch(/^Enter passphrase for \/home\/user\/\.ssh\/id_ed25519: ?$/);
    await type(term, 'faux');
    expect(promptOf(term)).toMatch(/^Bad passphrase, try again for \/home\/user\/\.ssh\/id_ed25519: ?$/);
    expect(await type(term, PHRASE)).toMatch(/^Identity added: \/home\/user\/\.ssh\/id_ed25519 \(camille\)$/m);
    expect(await type(term, 'ssh-add -l')).toMatch(/^256 SHA256:\S+ camille \(ED25519\)$/m);
  });
});
