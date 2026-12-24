/**
 * ssh from a Windows terminal dials like OpenSSH, and sshd on Windows guards its directory and its key files.
 *
 * Measured before the change, in a PowerShell of the terminal: ssh accepted any host key without the yes/no
 * question and ignored -i, the agent and the client configuration; host keys were commented root@<factory name>;
 * C:\ProgramData\ssh inherited Modify for Authenticated Users; authorized_keys writable by anyone was honoured;
 * a Windows Server announced the build of Windows 11; a session with DefaultShell PowerShell printed the
 * banner of cmd; leaving cmd printed "logout", a word only a login bash writes.
 *
 * Authorities: Win32-OpenSSH 8.6, sshconnect.c (host key question), win32compat/wmain_sshd.c (SDDL of the
 * directory, ssh-keygen -A as SYSTEM), win32compat/pwd.c (pw_name, lowercase, undecorated for SYSTEM),
 * win32compat/w32-sshfileperm.c and auth.c ("Bad permissions...", "Authentication refused.");
 * support.microsoft.com KB5011497 (OS Build 20348.587).
 *
 * Discrimination (git stash of the source files): 8 of 12 fail without the change. Pass either way: the two
 * WITNESS cases, "accepts it again under StrictModes no" (nothing was ever refused before) and "gives three
 * attempts at the password" (non-regression).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { WindowsTerminalSession } from '@/terminal/sessions/WindowsTerminalSession';

const SERVER_ADDRESS = '10.0.0.1';
const PASSWORD = 'admin';
const PHRASE = 'old rusty keyring';
const KEYS = 'C:\\ProgramData\\ssh\\administrators_authorized_keys';
const KEY = 'C:\\Users\\User\\key';
const ENTER = { key: 'Enter', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false };

describe('ssh between two Windows machines', () => {
  let server: WindowsServer;
  let client: WindowsPC;
  let terminal: WindowsTerminalSession;
  let console_: (line: string) => Promise<string>;

  const settle = async (): Promise<void> => { for (let turn = 0; turn < 12; turn++) await new Promise((done) => setTimeout(done, 5)); };
  const type = async (text: string): Promise<void> => {
    const mode = terminal.currentInputMode.type;
    if (mode === 'password') terminal.setPasswordBuf(text);
    else if (mode === 'interactive-text') terminal.setInputBuf(text);
    else terminal.setInput(text);
    terminal.handleKey(ENTER);
    await settle();
  };
  const screen = (): string => terminal.lines.map((line) => line.text).join('\n');
  const waiting = (): string => {
    const mode = terminal.currentInputMode;
    return mode.type === 'password' || mode.type === 'interactive-text' ? mode.promptText : '';
  };
  const authorise = async (): Promise<void> => {
    await client.executeCommand(`ssh-keygen -q -t ed25519 -N "${PHRASE}" -f ${KEY}`);
    const line = await client.executeCommand(`type ${KEY}.pub`);
    server.getFileSystem().createFile(KEYS, `${line.trim()}\n`);
  };

  beforeEach(async () => {
    server = new WindowsServer('SRV', 0, 0);
    client = new WindowsPC('windows-pc', 'PC', 0, 0);
    server.powerOn();
    client.powerOn();
    new Cable('link').connect(server.getPort('eth0')!, client.getPort('eth0')!);
    server.configureInterface('eth0', new IPAddress(SERVER_ADDRESS), new SubnetMask('255.255.255.0'));
    client.configureInterface('eth0', new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
    server.setCurrentUser('Administrator');
    const { subShell } = PowerShellSubShell.create(server);
    console_ = async (line) => (await subShell.processLine(line)).output.join('\n').trim();
    terminal = new WindowsTerminalSession('term', client);
    await settle();
    await type('powershell');
  });

  it('asks before trusting an unknown host, and leaves when the answer is no', async () => {
    await type(`ssh Administrator@${SERVER_ADDRESS}`);
    expect(screen()).toContain(`The authenticity of host '${SERVER_ADDRESS} (${SERVER_ADDRESS})' can't be established.`);
    expect(waiting()).toBe('Are you sure you want to continue connecting (yes/no/[fingerprint])? ');
    await type('no');
    expect(screen()).toContain('Host key verification failed.');
  });

  it('opens the session after yes and the password, and leaves cmd without the word logout', async () => {
    await type(`ssh.exe Administrator@${SERVER_ADDRESS}`);
    await type('yes');
    expect(waiting()).toBe(`Administrator@${SERVER_ADDRESS}'s password: `);
    await type(PASSWORD);
    await type('hostname');
    expect(screen()).toMatch(/^SRV$/m);
    await type('exit');
    expect(screen()).toContain(`Connection to ${SERVER_ADDRESS} closed.`);
    expect(screen()).not.toMatch(/^logout$/m);
  });

  it('unlocks the key named by -i with its passphrase', async () => {
    await authorise();
    await type(`ssh -i ${KEY} Administrator@${SERVER_ADDRESS}`);
    await type('yes');
    expect(waiting()).toBe(`Enter passphrase for key '${KEY}': `);
    await type(PHRASE);
    await type('hostname');
    expect(screen()).toMatch(/^SRV$/m);
  });

  it('gives three attempts at the password', async () => {
    await type(`ssh Administrator@${SERVER_ADDRESS}`);
    await type('yes');
    for (let attempt = 0; attempt < 3; attempt++) await type('wrong');
    expect(screen().match(/Permission denied, please try again\./g)).toHaveLength(2);
    expect(screen()).toContain(`Administrator@${SERVER_ADDRESS}: Permission denied (publickey,password).`);
  });

  it('comments the host keys with the account that made them', async () => {
    expect(await console_('Get-Content C:\\ProgramData\\ssh\\ssh_host_ed25519_key.pub')).toMatch(/ system@SRV$/i);
  });

  it('lets ordinary accounts read the directory of sshd, not write in it', async () => {
    const acl = await console_('icacls C:\\ProgramData\\ssh');
    expect(acl).toContain('NT AUTHORITY\\Authenticated Users:(OI)(CI)(RX)');
    expect(acl).not.toContain('BUILTIN\\Users');
    expect(await console_('icacls C:\\ProgramData\\ssh\\logs')).not.toContain('Authenticated Users');
  });

  const byKey = async (): Promise<string> => client.executeCommand(
    `ssh -o StrictHostKeyChecking=no -o BatchMode=yes -i ${KEY}2 Administrator@${SERVER_ADDRESS} hostname`);
  const authoriseWithoutPhrase = async (): Promise<void> => {
    await client.executeCommand(`ssh-keygen -q -t ed25519 -N "" -f ${KEY}2`);
    server.getFileSystem().createFile(KEYS, `${(await client.executeCommand(`type ${KEY}2.pub`)).trim()}\n`);
  };

  it('WITNESS: accepts a key file that others may only read', async () => {
    await authoriseWithoutPhrase();
    expect(await byKey()).toContain('SRV');
  });

  it('refuses a key file an ordinary account may write, and says for whom', async () => {
    await authoriseWithoutPhrase();
    await console_(`icacls ${KEYS} /grant "Users:M"`);
    expect(await byKey()).toContain('Permission denied');
    const log = await console_('Get-WinEvent -LogName OpenSSH/Operational | Select-Object -ExpandProperty Message');
    expect(log).toContain(`Bad permissions. Try removing permissions for user: BUILTIN\\Users (S-1-5-32-545) on file ${KEYS}.`);
    expect(log).toContain('Authentication refused.');
  });

  it('accepts it again under StrictModes no', async () => {
    await authoriseWithoutPhrase();
    await console_(`icacls ${KEYS} /grant "Users:M"`);
    const config = server.getFileSystem().readFile('C:\\ProgramData\\ssh\\sshd_config').content!;
    server.getFileSystem().createFile('C:\\ProgramData\\ssh\\sshd_config', `StrictModes no\n${config}`);
    await console_('Restart-Service sshd');
    expect(await byKey()).toContain('SRV');
  });

  it('announces the build of its own edition everywhere', async () => {
    const line = 'Microsoft Windows [Version 10.0.20348.587]';
    expect(await server.executeCommand('ver')).toContain(line);
    expect(new WindowsTerminalSession('own', server).cmdBanner.split('\n')[0]).toBe(line);
    expect(await console_('[Environment]::OSVersion.VersionString')).toContain('10.0.20348');
    await type(`ssh -o StrictHostKeyChecking=no Administrator@${SERVER_ADDRESS}`);
    await type(PASSWORD);
    expect(screen()).toContain(line);
  });

  it('WITNESS: a Windows 11 keeps its own', async () => {
    expect(await client.executeCommand('ver')).toContain('Microsoft Windows [Version 10.0.22631.6649]');
  });

  it('greets with PowerShell when the default shell is PowerShell', async () => {
    await console_('New-ItemProperty -Path HKLM:\\SOFTWARE\\OpenSSH -Name DefaultShell -Value C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe -PropertyType String -Force');
    await type(`ssh -o StrictHostKeyChecking=no Administrator@${SERVER_ADDRESS}`);
    const before = screen().length;
    await type(PASSWORD);
    expect(screen().slice(before)).toContain('PowerShell 7.6.0');
    expect(screen().slice(before)).not.toContain('Microsoft Windows [Version');
  });
});
