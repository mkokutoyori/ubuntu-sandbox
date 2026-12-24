/*
 * Probe: three defects measured on a terminal capture of ORA-PRD. (1) `sqlplus -s / as sysdba <<'E' ... E` typed at the prompt opened the interactive REPL
 * (banner, "Connected.", SQL> prompts) and the heredoc was never executed, because the sqlplus launcher matched every line starting with sqlplus; a line that reads
 * standard input (<< or <) is a batch run, like a cmdfile for rman. (2) `sqlplus -s` printed the banner and "Connected." in the REPL; silent mode prints neither.
 * (3) HOST ran in the machine's current identity, so `host whoami` answered root inside a session opened by oracle; it now runs as the user who launched sqlplus.
 *
 * Discriminated with git stash on src: 4 of 8 fall before the fix; the witnesses (a plain `sqlplus / as sysdba` still opens the REPL, `@script` still opens it, a login without -s keeps its banner,
 * and HOST without a launching user keeps the machine's identity) pass either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ShellFactory, reinstallDefaultShells } from '@/shell';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';

let server: LinuxServer;

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  reinstallDefaultShells();
  server = new LinuxServer('linux-server', 'ora-prd', 100, 100);
});

describe('which sqlplus lines open the REPL', () => {
  it('witness: a plain sysdba login opens it', () => {
    expect(ShellFactory.launcherKindFor('sqlplus / as sysdba', 'bash')).toBe('sqlplus');
  });
  it('witness: an @script line opens it, as sqlplus stays interactive after the script', () => {
    expect(ShellFactory.launcherKindFor('sqlplus / as sysdba @/tmp/x.sql', 'bash')).toBe('sqlplus');
  });
  it('a here-document is a batch run, silent or not', () => {
    expect(ShellFactory.launcherKindFor("sqlplus -s / as sysdba <<'E'", 'bash')).toBeNull();
    expect(ShellFactory.launcherKindFor('sqlplus / as sysdba <<EOF', 'bash')).toBeNull();
  });
  it('an input redirection is a batch run', () => {
    expect(ShellFactory.launcherKindFor('sqlplus -s / as sysdba < /tmp/x.sql', 'bash')).toBeNull();
  });
});

describe('silent mode in the REPL', () => {
  it('prints neither the banner nor the Connected to: block', () => {
    const shell = ShellFactory.create('sqlplus', { device: server, user: 'oracle', launchLine: 'sqlplus -s / as sysdba' } as never);
    expect(shell.getActivationBanner()).toEqual([]);
  });
  it('a login without -s still prints the banner and the Connected to: block', () => {
    const shell = ShellFactory.create('sqlplus', { device: server, user: 'oracle', launchLine: 'sqlplus / as sysdba' } as never);
    expect(shell.getActivationBanner().join('\n')).toContain('Connected to:');
  });
});

describe('HOST runs as the user who launched sqlplus', () => {
  it('answers oracle for a session opened by oracle', () => {
    const { subShell } = SqlPlusSubShell.create(server, ['/', 'as', 'sysdba'], 'oracle');
    expect(subShell.processLine('host whoami').output.join('\n').trim()).toBe('oracle');
  });
  it('witness: without a launching user it keeps the machine identity', () => {
    const { subShell } = SqlPlusSubShell.create(server, ['/', 'as', 'sysdba']);
    expect(subShell.processLine('host whoami').output.join('\n').trim()).toBe('root');
  });
});
