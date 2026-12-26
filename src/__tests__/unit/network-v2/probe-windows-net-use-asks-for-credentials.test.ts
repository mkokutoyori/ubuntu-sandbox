/*
 * `net use` and the keyboard. Measured on adf52f185: `net use \\SRV1\Data /user:bob *` sent the star as the password and answered error 1326,
 * and a connection refused with the credentials of the session printed the error without asking for others.
 * The three questions come from captured sessions: `Type the password for \\127.0.0.1\IPC$:` (google/grr-doc),
 * `The password or user name is invalid for ... / Enter the user name for 'server': / Enter the password for server:` (jasonmurray.org),
 * `Enter the password for 'lab\johndoe' to connect to '192.168.10.34':` (mubix/post-exploitation-wiki, Windows 2008).
 * Seven cases; five fall there. The two witnesses (a password on the line, no keyboard at all) pass either way.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WindowsTerminalSession } from '@/terminal/sessions/WindowsTerminalSession';
import { buildSmbLab, powershellOf, runPowershell, type SmbLab } from './_helpers/smbLab';

const BOB = 'Une-lampe-de-poche-1';
const DONE = 'The command completed successfully.';
const ASKED_AGAIN = ['The password or user name is invalid for \\\\SRV1\\Data.', '', "Enter the user name for 'SRV1': ", 'Enter the password for SRV1: '];

let lab: SmbLab;
let terminal: WindowsTerminalSession | null = null;

beforeEach(async () => {
  lab = await buildSmbLab();
  await lab.server.executeCommand(`net user bob ${BOB}`);
  await lab.client.executeCommand('net user lea Un-parapluie-rouge-7 /add');
});

afterEach(() => { terminal?.dispose(); terminal = null; });

async function typed(command: string, ...answers: string[]): Promise<string> {
  lab.client.setTypedInput(answers.length === 0 ? undefined : answers.join('\n'));
  return String(await lab.client.executeCmdCommand(command));
}

describe('net use and the keyboard', () => {
  it('a star asks for the password and never sends the star', async () => {
    expect(await typed('net use Z: \\\\SRV1\\Data /user:bob *', BOB)).toBe(`Type the password for \\\\SRV1\\Data: \n${DONE}`);
    expect(await typed('type Z:\\doc.txt')).toContain('hello from srv1');
  });

  it('a wrong password typed after the star is refused without a second question', async () => {
    const shown = await typed('net use Z: \\\\SRV1\\Data * /user:bob', 'rate');
    expect(shown).toContain('Type the password for \\\\SRV1\\Data: \nSystem error 1326 has occurred.');
    expect(shown).not.toContain('Enter the');
  });

  it('refused with the credentials of the session, it asks for a name and a password', async () => {
    lab.client.setCurrentUser('lea');
    expect(await typed('net use Z: \\\\SRV1\\Data', 'bob', BOB)).toBe([...ASKED_AGAIN, DONE].join('\n'));
    expect(await typed('type Z:\\doc.txt')).toContain('hello from srv1');
  });

  it('refused for the account it was given, it asks for that password alone', async () => {
    expect(await typed('net use \\\\SRV1\\Data /user:SRV1\\bob', BOB)).toBe(
      `The password or user name is invalid for \\\\SRV1\\Data.\n\nEnter the password for 'SRV1\\bob' to connect to 'SRV1': \n${DONE}`);
  });

  it('the terminal hides the password it asks for', async () => {
    terminal = new WindowsTerminalSession('t', lab.client);
    terminal.init();
    const settle = async (): Promise<void> => { for (let turn = 0; turn < 40; turn++) await new Promise((resolve) => setTimeout(resolve, 5)); };
    terminal.setInput('net use Z: \\\\SRV1\\Data /user:bob *');
    terminal.handleKey({ key: 'Enter', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false });
    await settle();
    expect(terminal.inputMode.type).toBe('password');
    terminal.setPasswordBuf(BOB);
    terminal.handleKey({ key: 'Enter', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false });
    await settle();
    const screen = terminal.lines.map((line) => line.text).join('\n');
    expect(screen).toContain(DONE);
    expect(screen).not.toContain(BOB);
  });
});

describe('witnesses', () => {
  it('a password on the line asks nothing', async () => {
    expect(await typed(`net use Z: \\\\SRV1\\Data ${BOB} /user:bob`)).toBe(DONE);
  });

  it('with no keyboard the refusal is the answer', async () => {
    lab.client.setCurrentUser('lea');
    expect(await runPowershell(powershellOf(lab.client), 'net use Z: \\\\SRV1\\Data')).toContain('System error 1326 has occurred.');
  });
});
