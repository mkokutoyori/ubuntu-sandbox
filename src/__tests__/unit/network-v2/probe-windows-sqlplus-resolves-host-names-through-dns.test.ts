/*
 * Probe — the Windows SQL*Plus client (Instant Client on a WindowsPC) resolves the host of `sqlplus user/pw@//name:1521/ORCL` and of a tnsnames.ora alias
 * through the machine's resolver: hosts file, then the DNS servers of the adapter over UDP/53 (WindowsPC.resolveHostnameSync, shared with the Linux client
 * through resolveOracleConnectTarget). Lab: Windows client, db host named "dbhost", DNS server on one switch, a marker table only on the db host.
 * Measured gaps, closed here: the alias of a Windows client was looked up in the Linux ORACLE_HOME path alone, so the tnsnames.ora of the Instant Client
 * (network\\admin, or TNS_ADMIN) was never read (ORA-12154 for every alias); an unresolved dotted name must answer ORA-12545. A single-label name resolves by
 * LLMNR on Windows (ping does the same), which is real behaviour and a witness here, not a defect.
 * Discriminated: against the base before the resolver commit (b34744c96^), 3 of 7 fall (hosts-file name, DNS-only name, DNS-only alias); against
 * that commit with only the alias lookup stashed, 2 of 7 fall (the two alias legs). The witnesses (address literal, LLMNR single-label name, dotted name
 * no resolver knows, a name the DNS does not know) pass on every tree.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { bindWindowsClient, windowsClientIdentity, windowsClientPaths } from '@/terminal/subshells/sqlplus/windowsClient';
import { configureResolved } from '@/__tests__/support/linkLocalResolution';

const CLIENT_DIRECTORY = 'C:\\oracle\\instantclient_19_23';

let windows: WindowsPC;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); resetAllOracleInstances(); Logger.reset();
  windows = new WindowsPC('windows-pc', 'WINPC');
  const db = new LinuxServer('linux-server', 'dbhost', 0, 0);
  const dns = new LinuxServer('linux-server', 'dnshost', 0, 0);
  const sw = new GenericSwitch('switch-generic', 'sw1', 8, 0, 0);
  new Cable('c0').connect(windows.getPorts()[0], sw.getPorts()[0]);
  new Cable('c1').connect(db.getPorts()[0], sw.getPorts()[1]);
  new Cable('c2').connect(dns.getPorts()[0], sw.getPorts()[2]);
  const mask = new SubnetMask('255.255.255.0');
  windows.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), mask);
  db.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), mask);
  dns.getPorts()[0].configureIP(new IPAddress('10.0.0.3'), mask);
  windows.installOracleInstantClient(CLIENT_DIRECTORY);
  const remote = SqlPlusSubShell.create(db, ['/', 'as', 'sysdba']);
  remote.subShell.processLine('CREATE TABLE system.marker (city VARCHAR2(20));');
  remote.subShell.processLine("INSERT INTO system.marker VALUES ('YAOUNDE');");
  remote.subShell.processLine('COMMIT;');
  remote.subShell.dispose();
  dns.dnsService.addRecord({ name: 'orahost.lab', type: 'A', value: '10.0.0.2', ttl: 3600 });
  dns.dnsService.start();
  await configureResolved(db, { LLMNR: 'yes' });
});

const connect = (identifier: string) => SqlPlusSubShell.createClient(
  windows, [`system/oracle@${identifier}`], windowsClientPaths(windows),
  (session) => bindWindowsClient(windows, session), windowsClientIdentity(windows));
const loginText = (identifier: string): string => {
  try { const created = connect(identifier); created.subShell.dispose(); return created.loginOutput.join('\n'); }
  catch (error) { return String(error); }
};
const reachesRemote = (identifier: string): boolean => {
  let created;
  try { created = connect(identifier); } catch { return false; }
  const rows = created.subShell.processLine('SELECT city FROM system.marker;').output.join(' ');
  created.subShell.dispose();
  return rows.includes('YAOUNDE');
};
const useDns = (): void => { windows.setDnsServers('eth0', ['10.0.0.3']); };
const addAlias = async (alias: string, host: string): Promise<void> => {
  await windows.executeCommand(`mkdir ${CLIENT_DIRECTORY}\\network\\admin`);
  const path = `${CLIENT_DIRECTORY}\\network\\admin\\tnsnames.ora`;
  windows.writeOracleClientPath(path, `${windows.readOracleClientPath(path) ?? ''}\n${alias} =\n  (DESCRIPTION =\n    (ADDRESS = (PROTOCOL = TCP)(HOST = ${host})(PORT = 1521))\n    (CONNECT_DATA = (SERVICE_NAME = ORCL))\n  )\n`);
};

describe('a host name is resolved by the Windows client machine', () => {
  it('WITNESS: an address literal reaches the remote database', () => {
    expect(reachesRemote('//10.0.0.2:1521/ORCL')).toBe(true);
  });
  it('a name in the hosts file reaches the remote database, by Easy Connect and by alias', async () => {
    windows.addHostsEntry('10.0.0.2', 'reporting');
    await addAlias('VIAHOSTS', 'reporting');
    expect(reachesRemote('//reporting:1521/ORCL')).toBe(true);
    expect(reachesRemote('VIAHOSTS')).toBe(true);
  });
  it('WITNESS: the single-label name of the remote device is answered by LLMNR, as ping does', () => {
    expect(reachesRemote('//dbhost:1521/ORCL')).toBe(true);
  });
  it('a dotted name no resolver knows answers ORA-12545', () => {
    expect(reachesRemote('//dbhost.lab:1521/ORCL')).toBe(false);
    expect(loginText('//dbhost.lab:1521/ORCL')).toContain('ORA-12545');
  });
  it('a name only the DNS knows reaches the remote database by Easy Connect', () => {
    useDns();
    expect(reachesRemote('//orahost.lab:1521/ORCL')).toBe(true);
  });
  it('a name only the DNS knows reaches the remote database through a tnsnames.ora alias', async () => {
    useDns();
    await addAlias('VIADNS', 'orahost.lab');
    expect(reachesRemote('VIADNS')).toBe(true);
  });
  it('a name the DNS does not know answers ORA-12545', () => {
    useDns();
    expect(loginText('//nosuch.lab:1521/ORCL')).toContain('ORA-12545');
  });
});
