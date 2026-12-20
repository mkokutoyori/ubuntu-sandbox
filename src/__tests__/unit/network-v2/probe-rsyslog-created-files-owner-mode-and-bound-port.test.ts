/*
 * The files rsyslogd creates carry the identity it has when it creates them and the mode its C code passes to open().
 * Source: rsyslog v8.2610.0 (the version the simulator announces). After $PrivDropToUser syslog (Ubuntu's default
 * rsyslog.conf), every file written at run time belongs to syslog: runtime/queue_da.c creates the <prefix>.da-engine
 * marker 0600, runtime/segdisk_store.c the segment state file 0600. The listeners are bound before the privilege drop
 * (activateCnfPrePrivDrop in plugins/imudp/imudp.c and plugins/imtcp/imtcp.c, whose tcpsrvConstructFinalize opens the
 * sockets), so their port files belong to root: imudp writeListenPortFile() opens S_IRUSR|S_IWUSR, runtime/nsd_ptcp.c
 * fopen(..., "w+") gets 0666 & ~umask. Both print the port getsockname() returned with "%u"/"%d" and no newline, and
 * nsd_ptcp writes its file only when the configured port is 0.
 * Measured before the fix (git stash on src/network): 6 of the 7 cases fall - every file came out root:root 0644 (the
 * adapter wrote as uid 0 with umask 022 whatever the caller), an imudp socket bound to port 0 kept port 0 (no ephemeral
 * port, ss showed 127.0.0.1:*), both port files held "0\n" while imtcp listened on a real port, and imtcp wrote the file
 * for a fixed port too.
 * Pass either way: the WITNESS (rsyslogd runs as syslog and the .segq directory, created through mkdir with the daemon's
 * credentials, is drwx------ syslog syslog), which proves the lab drops privileges and fills the disk queue.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, IPAddress, SubnetMask, resetCounters } from '@/network/core/types';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

const SPOOL = '/var/spool/rsyslog';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  EquipmentRegistry.resetInstance();
  Logger.clear();
});

async function server(config: string): Promise<LinuxServer> {
  const sw = new GenericSwitch('switch-generic', 'sw', 8, 0, 0);
  const host = new LinuxServer('linux-server', 'sender', 0, 0);
  new Cable('c0').connect(host.getPorts()[0], sw.getPorts()[0]);
  host.getPorts()[0].configureIP(new IPAddress('192.168.100.10'), new SubnetMask('255.255.255.0'));
  [host, sw].forEach((d) => d.powerOn());
  await host.executeCommand(`cat > /etc/rsyslog.d/90-probe.conf <<'FIN'\n${config}\nFIN`);
  await host.executeCommand('systemctl restart rsyslog');
  return host;
}

const QUEUED = '*.* action(type="omfwd" target="127.0.0.1" port="10514" protocol="tcp" queue.type="LinkedList" '
  + 'queue.filename="q" queue.saveOnShutdown="on" action.resumeRetryCount="-1")';

async function queuedThenStopped(): Promise<LinuxServer> {
  const host = await server(QUEUED);
  await host.executeCommand('logger -t probe "queued"');
  await host.executeCommand('systemctl stop rsyslog');
  return host;
}

const ownership = (host: LinuxServer, path: string): Promise<string> => host.executeCommand(`stat -c '%A %U %G' ${path}`);

describe('files created by rsyslogd: owner, mode and the bound port', () => {
  it('WITNESS: rsyslogd runs as syslog and its queue directory belongs to syslog', async () => {
    const host = await server(QUEUED);
    expect(await host.executeCommand('ps -o user= -C rsyslogd')).toBe('syslog');
    await host.executeCommand('logger -t probe "queued"');
    await host.executeCommand('systemctl stop rsyslog');
    expect(await ownership(host, `${SPOOL}/q.segq`)).toBe('drwx------ syslog syslog');
  }, 30_000);

  it('the disk queue marker is written by syslog with mode 0600', async () => {
    const host = await queuedThenStopped();
    expect(await ownership(host, `${SPOOL}/q.da-engine`)).toBe('-rw------- syslog syslog');
  }, 30_000);

  it('every file of the segment directory, the state file included, is syslog 0600', async () => {
    const host = await queuedThenStopped();
    const listing = (await host.executeCommand(`stat -c '%A %U %G %n' ${SPOOL}/q.segq/*`)).split('\n');
    expect(listing.some((line) => line.endsWith('/state'))).toBe(true);
    for (const line of listing) expect(line).toMatch(/^-rw------- syslog syslog /);
  }, 30_000);

  it('imudp bound to port 0 gets an ephemeral port and writes it, without a newline, to its port file', async () => {
    const host = await server('module(load="imudp")\ninput(type="imudp" port="0" address="127.0.0.1" listenPortFileName="/var/spool/rsyslog/udp.port")');
    const written = await host.executeCommand(`cat ${SPOOL}/udp.port; echo '|'`);
    expect(written).toMatch(/^\d+\|$/);
    const port = written.slice(0, -1);
    expect(Number(port)).toBeGreaterThan(0);
    expect(await host.executeCommand('ss -lunpH')).toMatch(new RegExp(`127\\.0\\.0\\.1:${port}\\s.*"rsyslogd"`));
  }, 30_000);

  it('the imudp port file is created by root before the privilege drop, mode 0600', async () => {
    const host = await server('module(load="imudp")\ninput(type="imudp" port="0" address="127.0.0.1" listenPortFileName="/var/spool/rsyslog/udp.port")');
    expect(await ownership(host, `${SPOOL}/udp.port`)).toBe('-rw------- root root');
  }, 30_000);

  it('imtcp bound to port 0 writes the port it listens on, without a newline, as root 0644', async () => {
    const host = await server('module(load="imtcp")\ninput(type="imtcp" port="0" address="127.0.0.1" listenPortFileName="/var/spool/rsyslog/tcp.port")');
    const written = await host.executeCommand(`cat ${SPOOL}/tcp.port; echo '|'`);
    expect(written).toMatch(/^\d+\|$/);
    const port = written.slice(0, -1);
    expect(await host.executeCommand('ss -ltnpH')).toMatch(new RegExp(`127\\.0\\.0\\.1:${port}\\s.*"rsyslogd"`));
    expect(await ownership(host, `${SPOOL}/tcp.port`)).toBe('-rw-r--r-- root root');
  }, 30_000);

  it('imtcp on a fixed port writes no port file', async () => {
    const host = await server('module(load="imtcp")\ninput(type="imtcp" port="10514" listenPortFileName="/var/spool/rsyslog/tcp.port")');
    expect(await host.executeCommand('ss -ltnpH')).toMatch(/:10514\s.*"rsyslogd"/);
    expect(await host.executeCommand(`test -e ${SPOOL}/tcp.port; echo $?`)).toBe('1');
  }, 30_000);
});
