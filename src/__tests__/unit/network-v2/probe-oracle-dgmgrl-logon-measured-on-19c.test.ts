/**
 * How dgmgrl logs on, measured on ora19x (19.9.1; captures kept beside the measurement scripts): the banner is
 * "DGMGRL for Linux: Release 19.0.0.0.0 - Production on <date>" and a Version line, with no blank line before it;
 * `dgmgrl /` connects AS SYSDG ("Connected as SYSDG.", V$SESSION.USERNAME SYSDG) and a credentialed connect AS SYSDBA;
 * -silent prints "Connected to" but not "Connected as"; `dgmgrl` with no identifier is not logged on until CONNECT,
 * and every command answers "not logged on"; a remote logon is refused with the server's error (ORA-01017 for a
 * wrong password), a listener nobody serves with "Unable to connect to database using <address>", the error and
 * "Failed.".
 *
 * The simulator printed a one-line banner, connected every `/` AS SYSDBA, printed "Connected as" under -silent,
 * connected `dgmgrl` alone to the local database, refused CONNECT as a syntax error, and never checked a remote
 * logon: the remote broker commands then went with a hard-coded SYS/oracle and a hard-coded client identity
 * ('oracle'@'primary').
 *
 * Typed commands are not echoed when they come from a pipe, and -silent prints no prompt; the broker of this lab is not
 * started, so a connected session answers ORA-16525.
 *
 * Discriminated with `git stash push -- src/terminal`: 8 of the 9 cases fail (the OS-authentication case, a member of
 * dba with a wrong SYS password still connected AS SYSDBA, fails on the -silent line it reads; it also keeps the new
 * logon from refusing what 19c admits). The WITNESS (a credentialed local connect reaches the broker AS SYSDBA) passes
 * either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask, MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { getOracleDatabase, resetAllOracleInstances } from '@/terminal/commands/database';

const ORACLE_IP = '10.0.0.20';
const ADUMP = '/u01/app/oracle/admin/ORCL/adump';

beforeEach(() => {
  resetCounters();
  MACAddress.resetCounter();
  resetDeviceCounters();
  Logger.reset();
  EquipmentRegistry.resetInstance();
  resetAllOracleInstances();
});

function buildLab(): { server: LinuxServer; client: LinuxServer } {
  const lan = new GenericSwitch('switch-generic', 'lan', 4, 0, 0);
  const server = new LinuxServer('linux-server', 'srv-oracle', 0, 0);
  const client = new LinuxServer('linux-server', 'srv-backup', 0, 0);
  new Cable('a').connect(server.getPort('eth0')!, lan.getPorts()[0]);
  new Cable('b').connect(client.getPort('eth0')!, lan.getPorts()[1]);
  const mask = new SubnetMask('255.255.255.0');
  server.getPorts()[0].configureIP(new IPAddress(ORACLE_IP), mask);
  client.getPorts()[0].configureIP(new IPAddress('10.0.0.30'), mask);
  getOracleDatabase(server.id);
  getOracleDatabase(client.id);
  return { server, client };
}

const lines = (text: unknown): string[] => String(text).split('\n');

const asOracle = (server: LinuxServer, command: string): Promise<string> =>
  server.executeCommand(`su - oracle -c "${command} <<'EOF'\nshow configuration;\nEOF"`).then(String);

describe('how dgmgrl logs on, as 19c does', () => {
  it('the banner carries the date and the Version line, with no blank line before it', async () => {
    const { server } = buildLab();
    const out = lines(await asOracle(server, 'dgmgrl /'));
    expect(out[0]).toMatch(/^DGMGRL for Linux: Release 19\.0\.0\.0\.0 - Production on \w{3} \w{3} \d{2} \d{2}:\d{2}:\d{2} \d{4}$/);
    expect(out.slice(1, 6)).toEqual([
      'Version 19.3.0.0.0',
      '',
      'Copyright (c) 1982, 2019, Oracle and/or its affiliates.  All rights reserved.',
      '',
      'Welcome to DGMGRL, type "help" for information.',
    ]);
  });

  it('dgmgrl / connects AS SYSDG, and the server audits a SYSDG logon', async () => {
    const { server } = buildLab();
    const out = lines(await asOracle(server, 'dgmgrl /'));
    expect(out.slice(6, 8)).toEqual(['Connected to "ORCL"', 'Connected as SYSDG.']);
    expect(String(await server.executeCommand(`grep -h -A1 "DATABASE USER:\\[1\\] '/'" ${ADUMP}/*.aud`))).toContain("PRIVILEGE :[5] 'SYSDG'");
  });

  it('-silent prints Connected to, not Connected as', async () => {
    const { server } = buildLab();
    const out = lines(await asOracle(server, 'dgmgrl -silent /'));
    expect(out[0]).toBe('Connected to "ORCL"');
    expect(out.some((line) => line.startsWith('Connected as'))).toBe(false);
  });

  it('dgmgrl with no identifier is not logged on until CONNECT, which connects AS SYSDG', async () => {
    const { server } = buildLab();
    const out = String(await server.executeCommand(`su - oracle -c "dgmgrl -silent <<'EOF'\nshow configuration;\nconnect /\nshow configuration;\nEOF"`));
    expect(lines(out)).toEqual([
      'not logged on',
      'Connected to "ORCL"',
      'ORA-16525: The Oracle Data Guard broker is not yet available.',
      '',
      'Configuration details cannot be determined by DGMGRL',
    ]);
  });

  it('a remote logon with a wrong password is refused with ORA-01017, and nothing reaches the broker', async () => {
    const { client } = buildLab();
    const out = await asOracle(client, `dgmgrl sys/wrong@${ORACLE_IP}:1521/ORCL`);
    expect(out).toContain('Welcome to DGMGRL, type "help" for information.\nORA-01017: invalid username/password; logon denied\n\nDGMGRL> not logged on');
    expect(out).not.toContain('Connected');
  });

  it('a listener nobody serves answers Unable to connect, the error and Failed.', async () => {
    const { client } = buildLab();
    const out = await asOracle(client, `dgmgrl sys/oracle@${ORACLE_IP}:1599/ORCL`);
    expect(out).toContain(`Unable to connect to database using ${ORACLE_IP}:1599/ORCL\nORA-12541: TNS:no listener\n\nFailed.\nDGMGRL> not logged on`);
  });

  it('remote broker commands go with the typed credentials and the client identity', async () => {
    const { server, client } = buildLab();
    await server.executeCommand(`su - oracle -c "sqlplus -s / as sysdba <<'EOF'\nALTER USER sys IDENTIFIED BY Changed_1;\nEOF"`);
    const out = await asOracle(client, `dgmgrl sys/Changed_1@${ORACLE_IP}:1521/ORCL`);
    expect(out).toContain('Connected as SYSDBA.\nDGMGRL> ORA-16525: The Oracle Data Guard broker is not yet available.');
    const hosts = lines(await server.executeCommand(`grep -h "USERHOST:" ${ADUMP}/*.aud | sort -u`));
    expect(hosts).toContain("USERHOST:[10] 'srv-backup'");
    expect(hosts).not.toContain("USERHOST:[7] 'primary'");
  });

  it('a member of dba with a wrong SYS password is connected AS SYSDBA: OS authentication wins', async () => {
    const { server } = buildLab();
    const out = await asOracle(server, 'dgmgrl -silent sys/wrong');
    expect(lines(out).slice(0, 3)).toEqual(['Connected to "ORCL"', 'ORA-16525: The Oracle Data Guard broker is not yet available.', '']);
  });

  it('WITNESS — a credentialed local connect reaches the broker AS SYSDBA', async () => {
    const { server } = buildLab();
    const out = await asOracle(server, 'dgmgrl sys/oracle');
    expect(out).toContain('Connected to "ORCL"\nConnected as SYSDBA.\nDGMGRL> ORA-16525: The Oracle Data Guard broker is not yet available.');
  });
});
