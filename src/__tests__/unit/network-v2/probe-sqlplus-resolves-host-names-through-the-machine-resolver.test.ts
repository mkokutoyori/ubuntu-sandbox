/*
 * Probe — `sqlplus user/pw@//name:1521/ORCL` and a tnsnames.ora alias with HOST = name resolve the name through the client machine's own resolver
 * (/etc/hosts, then the DNS over UDP/53), as CLAUDE.md rule 1b demands. Measured before the fix (lab: client, db host named "dbhost", DNS server on one
 * switch; a marker table exists only on the db host): resolveOneAddress matched the name against the hostname of every device of the topology
 * (findEquipmentByHostname), so "dbhost" connected with no /etc/hosts entry and no DNS record, where a real client answers ORA-12545, and a name only the DNS
 * knows never connected, resolveByDialing accepting dotted addresses alone. The name now goes through the device's synchronous resolver
 * (LinuxMachine.resolveHostnameSync, WindowsPC.resolveHostnameSync) and findEquipmentByHostname is deleted.
 * Discriminated with git stash of src: 4 of 6 fall before the fix (the /etc/hosts name, which the topology walk never read; the unknown name; the DNS-only name
 * and the DNS-only alias); the witnesses (address literal, a name the DNS does not know) pass either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';

const TNSNAMES = '/u01/app/oracle/product/19c/dbhome_1/network/admin/tnsnames.ora';

let client: LinuxServer;
let dns: LinuxServer;

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); resetAllOracleInstances(); Logger.reset();
  client = new LinuxServer('linux-server', 'appclient', 0, 0);
  const db = new LinuxServer('linux-server', 'dbhost', 0, 0);
  dns = new LinuxServer('linux-server', 'dnshost', 0, 0);
  const sw = new GenericSwitch('switch-generic', 'sw1', 8, 0, 0);
  [client, db, dns].forEach((device, index) => new Cable(`c${index}`).connect(device.getPorts()[0], sw.getPorts()[index]));
  const mask = new SubnetMask('255.255.255.0');
  client.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), mask);
  db.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), mask);
  dns.getPorts()[0].configureIP(new IPAddress('10.0.0.3'), mask);
  const remote = SqlPlusSubShell.create(db, ['/', 'as', 'sysdba']);
  remote.subShell.processLine('CREATE TABLE system.marker (city VARCHAR2(20));');
  remote.subShell.processLine("INSERT INTO system.marker VALUES ('YAOUNDE');");
  remote.subShell.processLine('COMMIT;');
  remote.subShell.dispose();
  SqlPlusSubShell.create(client, ['/', 'as', 'sysdba']).subShell.dispose();
  dns.dnsService.addRecord({ name: 'orahost.lab', type: 'A', value: '10.0.0.2', ttl: 3600 });
  dns.dnsService.start();
});

const reachesRemote = (identifier: string): boolean => {
  let created;
  try { created = SqlPlusSubShell.create(client, [`system/oracle@${identifier}`]); } catch { return false; }
  const rows = created.subShell.processLine('SELECT city FROM system.marker;').output.join(' ');
  created.subShell.dispose();
  return rows.includes('YAOUNDE');
};
const loginText = (identifier: string): string => {
  try { const created = SqlPlusSubShell.create(client, [`system/oracle@${identifier}`]); created.subShell.dispose(); return created.loginOutput.join('\n'); }
  catch (error) { return String(error); }
};
const useDns = (): Promise<string> => client.executeCommand(`sudo sh -c 'echo "nameserver 10.0.0.3" > /etc/resolv.conf'`);
const addAlias = (alias: string, host: string): void => {
  client.writeFileFromEditor(TNSNAMES, `${client.readFileForEditor(TNSNAMES) ?? ''}\n${alias} =\n  (DESCRIPTION =\n    (ADDRESS = (PROTOCOL = TCP)(HOST = ${host})(PORT = 1521))\n    (CONNECT_DATA = (SERVICE_NAME = ORCL))\n  )\n`);
};

describe('a host name is resolved by the client machine', () => {
  it('WITNESS: an address literal reaches the remote database', () => {
    expect(reachesRemote('//10.0.0.2:1521/ORCL')).toBe(true);
  });
  it('WITNESS: a name in /etc/hosts reaches the remote database, by Easy Connect and by alias', async () => {
    await client.executeCommand("echo '10.0.0.2 reporting' >> /etc/hosts");
    addAlias('VIAHOSTS', 'reporting');
    expect(reachesRemote('//reporting:1521/ORCL')).toBe(true);
    expect(reachesRemote('VIAHOSTS')).toBe(true);
  });
  it('the name of the remote device, known to no resolver, answers ORA-12545', () => {
    expect(reachesRemote('//dbhost:1521/ORCL')).toBe(false);
    expect(loginText('//dbhost:1521/ORCL')).toContain('ORA-12545');
  });
  it('a name only the DNS knows reaches the remote database by Easy Connect', async () => {
    await useDns();
    expect(reachesRemote('//orahost.lab:1521/ORCL')).toBe(true);
  });
  it('a name only the DNS knows reaches the remote database through a tnsnames.ora alias', async () => {
    await useDns();
    addAlias('VIADNS', 'orahost.lab');
    expect(reachesRemote('VIADNS')).toBe(true);
  });
  it('a name the DNS does not know answers ORA-12545', async () => {
    await useDns();
    expect(loginText('//nosuch.lab:1521/ORCL')).toContain('ORA-12545');
  });
});
