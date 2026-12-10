/**
 * Captured session (sqlplus launched as root): `sqlplus @hr://localhost:1521/ORCL` printed ORA-12545 and left an unconnected SQL> prompt although "@name" is a script, `sqlplus hr@://localhost:1521/ORCL` answered
 * ORA-12154 where Oracle Free 23.26.4 answers ORA-12538 (TNS:no such protocol adapter) after the password prompt, a bare `sqlplus` left "Not connected." instead of asking "Enter user-name:", and after
 * `host su - oracle` the shell opened above SQL*Plus answered whoami "oracle" and pwd /home/oracle but prompted root@Server1:/home/oracle# with $HOME still /root.
 * Measured on the real container: `sqlplus @missing` prints SP2-0310: unable to open file "missing.sql" BEFORE "Enter user-name:", then logs in normally; the script is only skipped when it does not exist.
 * Now: the script argument is not a connect identifier, the login prompt appears (a script that exists runs right after a successful login), `://` is ORA-12538, the su prompt is oracle@Server1:~$ and su sets
 * HOME / USER / LOGNAME / SHELL (restored when the su shell is left).
 * Discrimination (git stash of the tracked sources): 5 of 7 cases fail before; the witness (a normal hr@//host:1521/ORCL login) and two su cases (environment restore, non-login su) pass either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';
import { ShellFactory } from '@/shell/ShellFactory';
import { reinstallDefaultShells } from '@/shell/registerDefaults';
import type { IShell } from '@/shell/IShell';

reinstallDefaultShells();

let bash: IShell;

beforeEach(() => {
  __setSuperuserIsOsdba(false);
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  bash = ShellFactory.create('bash', { device: new LinuxServer('linux-server', 'Server1'), user: 'root' });
});

const launch = async (line: string): Promise<IShell> => (await bash.processLine(line)).childShell as IShell;
const banner = (shell: IShell): string => shell.getActivationBanner().join('\n');
const type = async (shell: IShell, line: string) => (await shell.processLine(line));

describe('sqlplus launch', () => {
  it('witness: hr@//localhost:1521/ORCL asks the password and connects', async () => {
    const shell = await launch('sqlplus hr@//localhost:1521/ORCL');
    expect((shell as unknown as { initialPendingInput: { promptText: string } }).initialPendingInput.promptText).toBe('Enter password: ');
    expect((await type(shell, 'hr')).output).toContain('Connected to:');
  });
  it('@name is a script: SP2-0310 first, then Enter user-name:, no connect error', async () => {
    const shell = await launch('sqlplus @hr://localhost:1521/ORCL');
    expect(banner(shell)).toContain('SP2-0310: unable to open file "hr://localhost:1521/ORCL.sql"');
    expect(banner(shell)).not.toContain('ORA-12545');
    expect(shell.getPrompt()).toBe('Enter user-name: ');
    expect((await type(shell, 'hr')).pendingInput).toMatchObject({ kind: 'password' });
    expect((await type(shell, 'hr')).output).toContain('Connected to:');
  });
  it('a bare sqlplus asks for the user name', async () => {
    const shell = await launch('sqlplus');
    expect(shell.getPrompt()).toBe('Enter user-name: ');
    expect(banner(shell)).not.toContain('Not connected.');
  });
  it('an empty protocol (://) is ORA-12538, then the login dialog asks again', async () => {
    const shell = await launch('sqlplus hr@://localhost:1521/ORCL');
    const refused = await type(shell, 'hr');
    expect(refused.output.join('\n')).toContain('ORA-12538: TNS:no such protocol adapter');
    expect(refused.output.join('\n')).not.toContain('ORA-12154');
    expect(shell.getPrompt()).toBe('Enter user-name: ');
  });
});

describe('host su - oracle', () => {
  it('opens a shell prompted as oracle with its own HOME', async () => {
    const sqlplus = await launch('sqlplus hr/hr');
    const child = (await type(sqlplus, 'host su - oracle')).childShell as IShell;
    expect(child.getPrompt()).toBe('oracle@Server1:~$ ');
    expect((await type(child, 'echo $HOME')).output.join('')).toBe('/home/oracle');
    expect((await type(child, 'whoami')).output.join('')).toBe('oracle');
  });
  it('leaving it restores the caller environment', async () => {
    const sqlplus = await launch('sqlplus hr/hr');
    const child = (await type(sqlplus, 'host su - oracle')).childShell as IShell;
    await type(child, 'exit');
    expect((await type(sqlplus, 'host echo $HOME')).output.join('')).toBe('/root');
  });
  it('su with a non-login shell keeps the directory but still switches HOME and USER', async () => {
    await launch('sqlplus hr/hr');
    const result = await type(bash, "su oracle -c 'echo $HOME $USER'");
    expect(result.output.join('')).toContain('/home/oracle oracle');
  });
});
