/**
 * A member of Administrators whose token UAC filtered must not administer the machine until the elevation is granted.
 *
 * Measured before the fix: `whoami /groups` of such an account printed `Medium Mandatory Level` and
 * `BUILTIN\Administrators ... Group used for deny only`, and the next line, `net user eve /add`, succeeded.
 *
 * Authorities: PowerShell v7.6.0, ProcessResources.resx `InvalidStartProcess` and Process.cs (Start-Process),
 * Win32 messages 5 and 1223, the values of ConsentPromptBehaviorAdmin/User the simulator already ships.
 *
 * Discrimination (git stash of the source files): 12 of the 14 cases fall.
 * WITNESSES (green before the fix): the built-in Administrator keeps a full token; a standard user stays refused.
 */
import { describe, expect, it } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { WindowsTerminalSession } from '@/terminal/sessions/WindowsTerminalSession';
import type { IShell } from '@/shell/IShell';

const CANCELLED = 'Start-Process: This command cannot be run due to the error: The operation was canceled by the user.';
const UAC = 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System';

interface Desk { type(line: string, keyboard?: string): Promise<string>; prompt(): string }

function desk(machine: WindowsPC): Desk {
  const shell = PowerShellSubShell.create(machine).subShell;
  const windows: IShell[] = [];
  return {
    prompt: () => windows.at(-1)?.getPrompt() ?? shell.getPrompt(),
    type: async (line, keyboard) => {
      machine.setTypedInput(keyboard);
      const top = windows.at(-1);
      const result = top === undefined ? await shell.processLine(line) : await top.processLine(line);
      machine.setTypedInput(undefined);
      if (top !== undefined && result.exit === true) windows.pop()?.dispose();
      if (result.childShell !== undefined) windows.push(result.childShell);
      return result.output.join('\n');
    },
  };
}

async function serverWithTechnician(): Promise<WindowsServer> {
  const server = new WindowsServer('SRV');
  await server.executeCommand('net user tech Montagne-2025! /add');
  await server.executeCommand('net localgroup Administrators tech /add');
  await server.executeCommand('net user julie Rivage-2025! /add');
  return server;
}

async function asTechnician(): Promise<{ server: WindowsServer; screen: Desk }> {
  const server = await serverWithTechnician();
  server.setCurrentUser('tech');
  return { server, screen: desk(server) };
}

describe('Windows: a filtered token does not administer', () => {
  it('refuses to create an account, in cmd and in PowerShell alike', async () => {
    const { server, screen } = await asTechnician();
    expect(await screen.type('whoami /groups')).toMatch(/Administrators\s+Alias\s+S-1-5-32-544\s+Group used for deny only/);
    expect(await server.executeCommand('net user eve Soleil-2025! /add')).toContain('Access is denied.');
    await screen.type("New-LocalUser -Name eve -NoPassword");
    expect(server.getUserManager().getUser('eve')).toBeUndefined();
  });

  it('answers False to the usual administrator test', async () => {
    const { screen } = await asTechnician();
    const question = '([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)';
    expect(await screen.type(question)).toBe('False');
    await screen.type('Start-Process pwsh -Verb RunAs', 'yes');
    expect(await screen.type(question)).toBe('True');
  });

  it('does not let the filtered group open a folder reserved to Administrators', async () => {
    const server = await serverWithTechnician();
    await server.executeCommand('mkdir C:\\Coffre');
    await server.executeCommand('icacls C:\\Coffre /inheritance:r /grant Administrators:(OI)(CI)F');
    server.setCurrentUser('tech');
    expect(await server.executeCommand('echo x > C:\\Coffre\\a.txt')).toContain('Access is denied.');
  });

  it('opens an elevated window once the consent is given, and exit returns to the filtered one', async () => {
    const { server, screen } = await asTechnician();
    const shown = await screen.type('Start-Process pwsh -Verb RunAs', 'yes');
    expect(shown).toContain('User Account Control\nDo you want to allow this app to make changes to your device?');
    expect(screen.prompt()).toBe('PS C:\\Windows\\System32> ');
    expect(await screen.type('whoami /groups')).toContain('Mandatory Label\\High Mandatory Level');
    await screen.type('net user eve Soleil-2025! /add');
    expect(server.getUserManager().getUser('eve')).toBeDefined();
    await screen.type('exit');
    expect(await screen.type('whoami /groups')).toContain('Mandatory Label\\Medium Mandatory Level');
    expect(await screen.type('net user eve /delete')).toContain('Access is denied.');
  });

  it('elevates a cmd window too, and the shells opened from it inherit the token', async () => {
    const { screen } = await asTechnician();
    await screen.type('Start-Process cmd -Verb RunAs', 'y');
    expect(screen.prompt()).toBe('C:\\Windows\\System32>');
    await screen.type('powershell');
    expect(await screen.type('whoami /groups')).toContain('High Mandatory Level');
  });

  it('runs one elevated command given as an argument, without leaving a window', async () => {
    const { server, screen } = await asTechnician();
    await screen.type("Start-Process cmd -Verb RunAs -ArgumentList '/c net user eve Soleil-2025! /add'", 'yes');
    expect(server.getUserManager().getUser('eve')).toBeDefined();
    expect(await screen.type('whoami /groups')).toContain('Medium Mandatory Level');
  });

  it('reports the refusal of the consent as Start-Process does', async () => {
    const { screen } = await asTechnician();
    expect(await screen.type('Start-Process pwsh -Verb RunAs', 'no')).toContain(CANCELLED);
    expect(await screen.type('whoami /groups')).toContain('Medium Mandatory Level');
  });

  it('asks a standard user for an administrator account, and the window runs as that account', async () => {
    const server = await serverWithTechnician();
    server.setCurrentUser('julie');
    const screen = desk(server);
    const shown = await screen.type('Start-Process pwsh -Verb RunAs', 'julie\nRivage-2025!\ntech\nfaux\ntech\nMontagne-2025!');
    expect(shown).toContain('To continue, enter an admin user name and password.');
    expect(shown).toContain('The requested operation requires elevation.');
    expect(shown).toContain('The user name or password is incorrect. Try again.');
    expect(await screen.type('whoami')).toMatch(/^srv\\tech$/i);
    expect(await screen.type('whoami /groups')).toContain('High Mandatory Level');
    await screen.type('exit');
    expect(await screen.type('whoami')).toMatch(/^srv\\julie$/i);
  });

  it('obeys the consent policy: silent for 0, denied for a standard user whose policy is 0', async () => {
    const server = await serverWithTechnician();
    const admin = desk(server);
    await admin.type(`Set-ItemProperty '${UAC}' ConsentPromptBehaviorAdmin 0`);
    await admin.type(`Set-ItemProperty '${UAC}' ConsentPromptBehaviorUser 0`);
    server.setCurrentUser('tech');
    const tech = desk(server);
    expect(await tech.type('Start-Process pwsh -Verb RunAs')).toBe('');
    expect(await tech.type('whoami /groups')).toContain('High Mandatory Level');
    server.setCurrentUser('julie');
    expect(await desk(server).type('Start-Process pwsh -Verb RunAs')).toContain('due to the error: Access is denied.');
  });

  it('gives runas a filtered token, since runas is a logon and not an elevation', async () => {
    const server = await serverWithTechnician();
    server.setCurrentUser('julie');
    expect(await server.executeCommand('runas /user:tech "whoami /groups"')).toContain('Medium Mandatory Level');
  });

  it('gives a full token to an administrator who comes through SSH', async () => {
    const server = await serverWithTechnician();
    expect((await server.runExecAs('tech', 'net user eve Soleil-2025! /add')).output).toContain('The command completed successfully.');
    expect((await server.runExecAs('tech', 'whoami /groups')).output).toContain('High Mandatory Level');
  });

  it('opens the terminal of a PC as administrator from the canvas, consent included', async () => {
    const pc = new WindowsPC('windows-pc', 'PC');
    const terminal = new WindowsTerminalSession('t', pc, true);
    const enter = { key: 'Enter', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false };
    const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((resolve) => setTimeout(resolve, 0)); };
    const opening = terminal.init();
    await settle();
    expect(terminal.currentInputMode).toMatchObject({ type: 'interactive-text', promptText: expect.stringContaining('User Account Control') });
    terminal.setInputBuf('Administrator');
    terminal.handleKey(enter);
    await settle();
    expect(terminal.currentInputMode.type).toBe('password');
    terminal.setPasswordBuf('admin');
    terminal.handleKey(enter);
    await opening;
    expect(terminal.getPrompt()).toBe('C:\\Windows\\System32>');
  });

  it('WITNESS: the built-in Administrator administers without asking', async () => {
    const server = await serverWithTechnician();
    expect(await server.executeCommand('net user eve Soleil-2025! /add')).toContain('The command completed successfully.');
  });

  it('WITNESS: a standard user stays refused', async () => {
    const server = await serverWithTechnician();
    server.setCurrentUser('julie');
    expect(await server.executeCommand('net user eve Soleil-2025! /add')).toContain('Access is denied.');
  });
});
