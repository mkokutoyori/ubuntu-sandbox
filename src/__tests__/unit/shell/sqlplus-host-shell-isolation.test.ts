/**
 * SQL*Plus HOST: each HOST command is a child process, so a `cd` or an `su - alice` typed there must not leak into the machine's shell (captured bug: after `host su - alice`, `host pwd` printed /home/alice
 * and `host whoami` still answered root), and `host su - alice` opens an interactive shell of that user above SQL*Plus. Discrimination (git stash of the tracked sources): 3 of 4 cases fail before the fix;
 * the witness (HOST runs a command and prints its output) passes either way.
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

let server: LinuxServer;
let sqlplus: IShell;

beforeEach(async () => {
  __setSuperuserIsOsdba(true);
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'ORA');
  await server.executeCommand('useradd -m alice');
  const bash = ShellFactory.create('bash', { device: server, user: 'root' });
  const launched = await bash.processLine('sqlplus / as sysdba');
  sqlplus = launched.childShell as IShell;
});

const run = async (shell: IShell, line: string) => {
  const result = await shell.processLine(line);
  return { text: result.output.join('\n'), child: result.childShell };
};

describe('HOST isolation', () => {
  it('witness: HOST prints the command output', async () => {
    expect((await run(sqlplus, 'host echo hello')).text).toContain('hello');
  });
  it('does not keep a directory changed inside HOST', async () => {
    const before = (await run(sqlplus, 'host pwd')).text;
    await run(sqlplus, 'host cd /tmp');
    expect((await run(sqlplus, 'host pwd')).text).toBe(before);
  });
  it('opens an interactive shell of the target user for HOST su - alice', async () => {
    const { child } = await run(sqlplus, 'host su - alice');
    expect(child).toBeDefined();
    expect((await run(child as IShell, 'whoami')).text).toContain('alice');
  });
  it('leaves HOST whoami and pwd untouched after that shell is exited', async () => {
    const before = (await run(sqlplus, 'host pwd')).text;
    await run(sqlplus, 'host su - alice');
    expect((await run(sqlplus, 'host whoami')).text).toContain('root');
    expect((await run(sqlplus, 'host pwd')).text).toBe(before);
  });
});
