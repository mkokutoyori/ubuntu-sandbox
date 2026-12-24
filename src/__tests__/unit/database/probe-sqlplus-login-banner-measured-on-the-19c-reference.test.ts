/*
 * Probe: the SQL*Plus logon banner, measured on the Oracle 19c reference (SQL*Plus 19.3.0.0.0 against Enterprise Edition 19.0.0.0.0, container in UTC),
 * captures b1/b2 taken with `echo EXIT | sqlplus …` on 10 December 2026. What the real client prints and what the simulator printed:
 *   - the header carries the time: "SQL*Plus: Release 19.0.0.0.0 - Production on Thu Dec 10 11:50:29 2026" (the simulator printed "Thu Dec 10 2026");
 *   - a logon from the command line or the login dialog prints "Connected to:", the product line, "Version 19.3.0.0.0" and a blank line, preceded for an
 *     account that logged on before by "Last Successful login time: Thu Dec 10 2026 11:50:47 +00:00" and a blank line — the PREVIOUS successful logon, never for
 *     SYSDBA (the simulator printed "Connected.", which the real client keeps for CONNECT typed inside SQL*Plus);
 *   - `sqlplus /nolog` prints no "Not connected." line;
 *   - a refused logon re-prompts "Enter user-name: " (the simulator dropped to SQL> unconnected), and an empty password is ORA-01005;
 *   - DBA_USERS.LAST_LOGIN is TIMESTAMP(9) WITH TIME ZONE, shown "10-DEC-26 11.50.49.000000000 AM +00:00" (the simulator printed an ISO string), and the 19c
 *     Reference (DBA_USERS) says it "is not populated when a user connects to the database with administrative privileges" (the simulator filled it for SYS).
 * The idle instance was measured on the Oracle Free reference (SQL*Plus 23.26.4.0.0, capture i4/i5 of the same day; the 19c image was no longer on the
 * machine), and the 19c STARTUP page of the SQL*Plus reference shows the same "Connected to an idle instance." for CONNECT / AS SYSDBA: a SYSDBA logon to a
 * stopped instance prints that line and a blank line where "Connected to:" would be (the simulator printed "Connected to:" and the product), CONNECT inside
 * prints it alone (the simulator printed "Connected."), and EXIT prints "Disconnected" alone until a STARTUP has given the client the product banner (the
 * simulator printed "Disconnected from" the product).
 * Discriminated with git stash on src: 15 of 19 cases fall before the change. The four that pass either way are witnesses: CONNECT inside SQL*Plus still
 * prints "Connected.", EXIT still prints the two "Disconnected from" lines, `sqlplus -s` still prints nothing at logon, and EXIT after a STARTUP from an
 * idle instance prints them too.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetCounters, MACAddress, IPAddress, SubnetMask } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ShellFactory } from '@/shell/ShellFactory';
import { reinstallDefaultShells } from '@/shell/registerDefaults';
import type { IShell } from '@/shell/IShell';

reinstallDefaultShells();

const PRODUCT = 'Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production';
const GREETING = ['Connected to:', PRODUCT, 'Version 19.3.0.0.0', ''];
const at = (time: string): number => Date.parse(`2026-12-10T${time}Z`);

let server: LinuxServer;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'DB');
});

afterEach(() => { vi.useRealTimers(); });

const launch = (line: string, time: string): IShell => {
  server.getSystemClock().set(at(time));
  return ShellFactory.create('sqlplus', { device: server, user: 'oracle', launchLine: line } as never);
};
const banner = (shell: IShell): string[] => [...shell.getActivationBanner()];
const type = async (shell: IShell, line: string): Promise<string[]> => [...(await shell.processLine(line)).output];
const answer = async (shell: IShell, value: string): Promise<string[]> => [...(await shell.handleInput!(value)).output];
const afterCopyright = (shell: IShell): string[] => {
  const lines = banner(shell);
  return lines.slice(lines.findIndex((line) => line.startsWith('Copyright')) + 1);
};

async function createUser(name: string, time: string, privilege = 'CREATE SESSION'): Promise<void> {
  const dba = launch('sqlplus / as sysdba', time);
  await type(dba, `CREATE USER ${name} IDENTIFIED BY pw;`);
  if (privilege !== '') await type(dba, `GRANT ${privilege} TO ${name};`);
  await type(dba, 'EXIT');
}

describe('header', () => {
  it('carries the time of day, as the 19c client prints it', () => {
    launch('sqlplus / as sysdba', '11:50:00');
    const shell = launch('sqlplus / as sysdba', '11:50:29');
    expect(banner(shell).slice(0, 6)).toEqual([
      '', 'SQL*Plus: Release 19.0.0.0.0 - Production on Thu Dec 10 11:50:29 2026', 'Version 19.3.0.0.0', '',
      'Copyright (c) 1982, 2019, Oracle.  All rights reserved.', '',
    ]);
  });
});

describe('logon greeting', () => {
  it('SYSDBA: a blank line then Connected to:, never a last login time', () => {
    expect(afterCopyright(launch('sqlplus / as sysdba', '11:50:29'))).toEqual(['', '', ...GREETING]);
  });

  it('first logon of an account: no Last Successful login time', async () => {
    await createUser('zban', '11:50:40');
    expect(afterCopyright(launch('sqlplus zban/pw', '11:50:47'))).toEqual(['', '', ...GREETING]);
  });

  it('second logon: the time of the previous one, then the greeting', async () => {
    await createUser('zban', '11:50:40');
    await type(launch('sqlplus zban/pw', '11:50:47'), 'EXIT');
    expect(afterCopyright(launch('sqlplus zban/pw', '11:50:48'))).toEqual([
      '', 'Last Successful login time: Thu Dec 10 2026 11:50:47 +00:00', '', ...GREETING,
    ]);
  });

  it('a logon through the local listener reads the same last logon', async () => {
    await createUser('zban', '11:50:40');
    await type(launch('sqlplus zban/pw', '11:50:30'), 'EXIT');
    expect(afterCopyright(launch('sqlplus zban/pw@//localhost:1521/ORCL', '11:50:31'))).toEqual([
      '', 'Last Successful login time: Thu Dec 10 2026 11:50:30 +00:00', '', ...GREETING,
    ]);
  });

  it('from another machine: the header carries the client clock, the last logon comes from the server over Oracle Net', async () => {
    await createUser('zban', '11:50:20');
    await type(launch('sqlplus zban/pw', '11:50:30'), 'EXIT');
    const client = new LinuxServer('linux-server', 'CLIENT');
    const sw = new GenericSwitch('switch-generic', 'sw1', 8);
    new Cable('c1').connect(client.getPorts()[0], sw.getPorts()[0]);
    new Cable('c2').connect(server.getPorts()[0], sw.getPorts()[1]);
    client.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
    server.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
    server.getSystemClock().set(at('11:50:31'));
    client.getSystemClock().set(Date.parse('2026-12-11T08:00:00Z'));
    const remote = ShellFactory.create('sqlplus', { device: client, user: 'oracle', launchLine: 'sqlplus zban/pw@//10.0.0.2:1521/ORCL' } as never);
    expect(banner(remote)[1]).toBe('SQL*Plus: Release 19.0.0.0.0 - Production on Fri Dec 11 08:00:00 2026');
    expect(afterCopyright(remote)).toEqual(['', 'Last Successful login time: Thu Dec 10 2026 11:50:30 +00:00', '', ...GREETING]);
  });

  it('a logon refused for lack of CREATE SESSION is not a last logon', async () => {
    await createUser('nosess', '11:50:40', '');
    await type(launch('sqlplus nosess/pw', '11:50:41'), 'EXIT');
    const dba = launch('sqlplus / as sysdba', '11:50:42');
    await type(dba, 'GRANT CREATE SESSION TO nosess;');
    await type(dba, 'EXIT');
    expect(afterCopyright(launch('sqlplus nosess/pw', '11:50:43'))).toEqual(['', '', ...GREETING]);
  });

  it('the login dialog greets the same way', async () => {
    await createUser('zban', '11:50:40');
    const shell = launch('sqlplus', '11:50:47');
    await type(shell, 'zban');
    expect(await answer(shell, 'pw')).toEqual(['', ...GREETING]);
  });

  it('witness: CONNECT typed inside SQL*Plus answers Connected.', async () => {
    await createUser('zban', '11:50:40');
    const shell = launch('sqlplus zban/pw', '11:50:48');
    expect(await type(shell, 'CONNECT zban/pw')).toEqual(['Connected.']);
    expect(await type(shell, 'SHOW USER')).toEqual(['USER is "ZBAN"']);
  });

  it('witness: EXIT prints the two Disconnected from lines', async () => {
    const shell = launch('sqlplus / as sysdba', '11:50:29');
    expect(await type(shell, 'EXIT')).toEqual([`Disconnected from ${PRODUCT}`, 'Version 19.3.0.0.0']);
  });

  it('witness: sqlplus -s prints nothing at logon', () => {
    expect(banner(launch('sqlplus -s / as sysdba', '11:50:29'))).toEqual([]);
  });
});

describe('no logon', () => {
  it('/nolog prints no Not connected. line', () => {
    const shell = launch('sqlplus /nolog', '11:50:35');
    expect(afterCopyright(shell)).toEqual(['']);
    expect(shell.getPrompt()).toBe('SQL> ');
  });
});

describe('refused logon', () => {
  it('re-prompts Enter user-name:, an empty password is ORA-01005, the third failure exits', async () => {
    const shell = launch('sqlplus system/wrong', '11:50:33');
    expect(afterCopyright(shell)).toEqual(['', 'ERROR:', 'ORA-01017: invalid username/password; logon denied', '', '']);
    expect(shell.getPrompt()).toBe('Enter user-name: ');
    await type(shell, 'EXIT');
    expect(await answer(shell, '')).toEqual(['ERROR:', 'ORA-01005: null password given; logon denied', '', '']);
    expect(shell.getPrompt()).toBe('Enter user-name: ');
    await type(shell, 'system');
    const third = await answer(shell, 'wrong');
    expect(third.at(-1)).toBe('SP2-0157: unable to CONNECT to ORACLE after 3 attempts, exiting SQL*Plus');
  });
});

describe('DBA_USERS.LAST_LOGIN', () => {
  it('is a TIMESTAMP(9) WITH TIME ZONE holding the last logon, to the second', async () => {
    await createUser('zban', '11:50:40');
    const shell = launch('sqlplus zban/pw', '11:50:47');
    server.getSystemClock().set(at('11:50:49') + 437);
    await type(shell, 'CONNECT zban/pw');
    const dba = launch('sqlplus / as sysdba', '11:50:50');
    expect(await type(dba, "SELECT last_login FROM dba_users WHERE username = 'ZBAN';")).toEqual([
      '', 'LAST_LOGIN', '-'.repeat(75), '10-DEC-26 11.50.49.000000000 AM +00:00', '',
    ]);
  });

  it('is not populated by an administrative connection', async () => {
    const dba = launch('sqlplus / as sysdba', '11:50:29');
    const out = await type(dba, "SELECT COUNT(*) FROM dba_users WHERE username = 'SYS' AND last_login IS NULL;");
    expect(out.join('\n')).toMatch(/^ +1$/m);
  });
});

describe('idle instance', () => {
  const stopInstance = async (): Promise<void> => {
    const dba = launch('sqlplus / as sysdba', '11:50:29');
    await type(dba, 'SHUTDOWN IMMEDIATE');
    await type(dba, 'EXIT');
  };

  it('a SYSDBA logon prints Connected to an idle instance. and a blank line', async () => {
    await stopInstance();
    expect(afterCopyright(launch('sqlplus / as sysdba', '11:50:30'))).toEqual(['', 'Connected to an idle instance.', '']);
  });

  it('CONNECT / AS SYSDBA typed inside SQL*Plus prints the line alone', async () => {
    await stopInstance();
    const shell = launch('sqlplus /nolog', '11:50:30');
    expect(await type(shell, 'CONNECT / AS SYSDBA')).toEqual(['Connected to an idle instance.']);
  });

  it('EXIT prints Disconnected alone while the client has no product banner', async () => {
    await stopInstance();
    const shell = launch('sqlplus / as sysdba', '11:50:30');
    expect(await type(shell, 'SHOW USER')).toEqual(['USER is "SYS"']);
    expect(await type(shell, 'EXIT')).toEqual(['Disconnected']);
  });

  it('witness: after STARTUP, EXIT prints the two Disconnected from lines', async () => {
    await stopInstance();
    const shell = launch('sqlplus / as sysdba', '11:50:30');
    await type(shell, 'STARTUP');
    expect(await type(shell, 'EXIT')).toEqual([`Disconnected from ${PRODUCT}`, 'Version 19.3.0.0.0']);
  });
});
