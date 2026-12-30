/*
 * SNMP on the ASA: stations, communities, version 3 users, traps and views.
 * Authority: ASA command reference (the snmp-server and show snmp-server pages) and the MIBs of github.com/cisco/cisco-mibs
 * (CISCO-PRODUCTS-MIB for ciscoVASA, CISCO-FIREWALL-MIB, CISCO-SYSLOG-MIB, CISCO-IPSEC-FLOW-MONITOR-MIB). The station is
 * the ported net-snmp (snmpget, snmptrapd) of a Linux server: requests and traps cross the cable.
 * On the previous sources 10 of the 13 cases fall. Pass either way: the witness, and the two cases that expect no trap.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

interface Cli { executeCommand(line: string): Promise<string> }

const REFUSED = /ERROR: %/;
let clock: VirtualTimeScheduler;

async function type(device: Cli, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

async function meanwhile<T>(run: Promise<T>): Promise<T> {
  let done = false;
  void run.finally(() => { done = true; });
  while (!done) {
    clock.advance(500);
    await new Promise((resolve) => { setImmediate(resolve); });
  }
  return run;
}

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

async function lab(...settings: string[]) {
  const fw = new AsaFirewall('firewall-cisco', 'HQ', 0, 0);
  const lan = new GenericSwitch('switch-generic', 'LAN', 8, 0, 0);
  const nms = new LinuxServer('linux-server', 'NMS', 0, 0);
  const other = new LinuxServer('linux-server', 'OTHER', 0, 0);
  new Cable('a').connect(fw.getPort('GigabitEthernet0/0')!, lan.getPort('eth0')!);
  new Cable('b').connect(nms.getPort('eth0')!, lan.getPort('eth1')!);
  new Cable('c').connect(other.getPort('eth0')!, lan.getPort('eth2')!);
  const spare = new Cable('d');
  spare.connect(fw.getPort('GigabitEthernet0/3')!, lan.getPort('eth3')!);
  for (const [host, ip] of [[nms, '10.0.1.20'], [other, '10.0.1.30']] as const) await type(host, `sudo ip addr add ${ip}/24 dev eth0`, 'sudo ip link set eth0 up');
  await type(nms, "echo 'authCommunity log,execute,net s3cret' > /etc/snmp/snmptrapd.conf", 'snmptrapd -Lf /var/log/traps.log');
  await type(fw, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'nameif inside', 'ip address 10.0.1.1 255.255.255.0', 'no shutdown', 'interface GigabitEthernet0/3', 'no shutdown', 'exit', ...settings);
  const ask = (from: LinuxServer, options: string, oid = '1.3.6.1.2.1.1.1.0'): Promise<string> => meanwhile(from.executeCommand(`snmpget -r 0 -t 1 ${options} 10.0.1.1 ${oid}`));
  const traps = async (): Promise<string> => { clock.advance(1000); return nms.executeCommand('cat /var/log/traps.log'); };
  return { fw, nms, other, spare, ask, traps };
}

const V2 = 'snmp-server host inside 10.0.1.20 community s3cret version 2c';
const SILENT = /Timeout/;

describe('requests', () => {
  it('witness: a server configured on Linux answers in this lab', async () => {
    const { other, ask } = await lab();
    expect(await ask(other, '-v2c -c public')).toMatch(SILENT);
    expect(await meanwhile(other.executeCommand('ping -c 1 10.0.1.1'))).toContain(' 0% packet loss');
  });

  it('answers the configured station, with its community and its version only', async () => {
    const { nms, other, ask } = await lab(V2);
    expect(await ask(nms, '-v2c -c s3cret')).toContain('Cisco Adaptive Security Appliance Version 9.16');
    expect(await ask(nms, '-v2c -c public')).toMatch(SILENT);
    expect(await ask(nms, '-v1 -c s3cret')).toMatch(SILENT);
    expect(await ask(other, '-v2c -c s3cret')).toMatch(SILENT);
  });

  it('the global community serves a host that names none, and a trap host may not poll', async () => {
    const { fw, nms, ask } = await lab('snmp-server community shared', 'snmp-server host inside 10.0.1.20 poll version 2c');
    expect(await ask(nms, '-v2c -c shared')).toContain('Cisco Adaptive');
    await type(fw, 'snmp-server host inside 10.0.1.20 trap version 2c');
    expect(await ask(nms, '-v2c -c shared')).toMatch(SILENT);
  });

  it('identifies a virtual ASA, its interfaces and its load', async () => {
    const { nms, ask } = await lab(V2, 'snmp-server location Building 42, Sector 54', 'snmp-server contact EmployeeB');
    expect(await ask(nms, '-v2c -c s3cret -On', '1.3.6.1.2.1.1.2.0')).toContain('.1.3.6.1.4.1.9.1.1902');
    expect(await ask(nms, '-v2c -c s3cret', '1.3.6.1.2.1.1.6.0')).toContain('Building 42, Sector 54');
    expect(await ask(nms, '-v2c -c s3cret', '1.3.6.1.2.1.2.2.1.2.1')).toContain("Adaptive Security Appliance 'inside' interface");
    expect(await ask(nms, '-v2c -c s3cret', '1.3.6.1.4.1.9.9.147.1.2.2.2.1.5.40.6')).toMatch(/Gauge32: \d+/);
    expect(await ask(nms, '-v2c -c s3cret', '1.3.6.1.4.1.9.9.109.1.1.1.1.7.1')).toMatch(/Gauge32: \d+/);
  });

  it('version 3 proves the user and hides the exchange', async () => {
    const { fw, nms, other, ask } = await lab('snmp-server group ops v3 priv', 'snmp-server user admin ops v3 auth sha letmein12 priv aes 128 cisco12345', 'snmp-server host inside 10.0.1.20 version 3 admin');
    const priv = '-v3 -l authPriv -u admin -a SHA -A letmein12 -x AES -X cisco12345';
    expect(await ask(nms, priv)).toContain('Cisco Adaptive');
    expect(await ask(nms, '-v3 -l authNoPriv -u admin -a SHA -A letmein12')).not.toContain('Cisco Adaptive');
    expect(await ask(nms, priv.replace('letmein12', 'wrongpass'))).not.toContain('Cisco Adaptive');
    expect(await ask(other, priv)).toMatch(SILENT);
    const line = (await type(fw, 'show running-config snmp-server')).split('\n').find((each) => each.startsWith('snmp-server user'))!;
    expect(line).toMatch(/^snmp-server user admin ops v3 engineID 80000009fe[0-9a-f]{40} encrypted auth sha [0-9a-f]{2}(:[0-9a-f]{2}){19} priv aes 128 [0-9a-f]{2}(:[0-9a-f]{2}){15}$/);
    await type(fw, 'no snmp-server host inside 10.0.1.20', 'no snmp-server user admin', line, 'snmp-server host inside 10.0.1.20 version 3 admin');
    expect(await ask(nms, priv)).toContain('Cisco Adaptive');
  });
});

describe('traps', () => {
  it('a link going down and up reaches the station', async () => {
    const { spare, traps } = await lab(V2);
    spare.disconnect();
    expect(await traps()).toMatch(/OID: iso\.3\.6\.1\.6\.3\.1\.1\.5\.3/);
  });

  it('`no snmp-server enable traps snmp linkdown` silences that one', async () => {
    const { spare, traps } = await lab(V2, 'no snmp-server enable traps snmp linkdown');
    spare.disconnect();
    expect(await traps()).not.toMatch(/OID: iso\.3\.6\.1\.6\.3\.1\.1\.5\.3/);
  });

  it('a wrong community is an authentication failure', async () => {
    const { nms, ask, traps } = await lab(V2);
    await ask(nms, '-v2c -c guess');
    expect(await traps()).toMatch(/OID: iso\.3\.6\.1\.6\.3\.1\.1\.5\.5/);
  });

  it('`logging history` with `enable traps syslog` sends the messages', async () => {
    const { traps } = await lab(V2, 'logging enable', 'logging history notifications', 'names', 'snmp-server enable traps syslog', 'hostname EDGE');
    const log = await traps();
    expect(log).toContain("User 'enable_15' executed the 'hostname EDGE' command.");
    expect(log).toContain('111008');
    expect(log).not.toContain("'names'");
  });

  it('a poll host receives none', async () => {
    const { spare, traps } = await lab('snmp-server host inside 10.0.1.20 poll community s3cret version 2c');
    spare.disconnect();
    expect(await traps()).not.toMatch(/OID: iso\.3\.6\.1\.6\.3\.1\.1\.5\.3/);
  });
});

describe('the configuration and the views', () => {
  it('comes back word for word, communities hidden', async () => {
    const LINES = [
      'snmp-server group ops v3 auth', 'snmp-server host inside 10.0.1.20 poll community ***** version 2c', 'snmp-server host inside 10.0.1.30 trap udp-port 1162',
      'snmp-server location here', 'snmp-server contact me', 'snmp-server community *****', 'no snmp-server enable traps snmp warmstart', 'snmp-server enable traps syslog', 'snmp-server enable traps config',
      'snmp-server enable traps ipsec start stop', 'snmp-server enable traps cpu threshold rising', 'snmp-server listen-port 1161',
    ];
    const { fw } = await lab(...LINES.map((line) => line.replace('*****', 's3cret')));
    expect((await type(fw, 'show running-config snmp-server')).split('\n')).toEqual(LINES);
    await type(fw, 'clear configure snmp-server');
    expect(await type(fw, 'show running-config snmp-server')).toBe('');
  });

  it('the views name the hosts, the users and the counts', async () => {
    const { fw, nms, ask } = await lab(V2, 'snmp-server group ops v3 auth', 'snmp-server user bob ops v3 auth sha256 Passw0rd1');
    await ask(nms, '-v2c -c s3cret');
    expect(await type(fw, 'show snmp-server host')).toBe('host ip = 10.0.1.20, interface = inside trap poll community ***** version 2c');
    expect(await type(fw, 'show snmp-server user bob')).toMatch(/^User name: bob\nEngine ID: 80000009fe[0-9a-f]{40}\nstorage-type: nonvolatile\s+active access-list: N\/A\nRowstatus: active\nAuthentication Protocol: SHA256\nPrivacy protocol: None\nGroup name: ops$/);
    expect(await type(fw, 'show snmp-server group')).toContain('groupname: ops');
    expect(await type(fw, 'show snmp-server statistics')).toMatch(/^1 SNMP packets input\n[\s\S]*\n {4}1 Get-request PDUs\n[\s\S]*\n {4}1 Response PDUs\n/);
    await type(fw, 'end', 'clear snmp-server statistics');
    expect(await type(fw, 'show snmp-server statistics')).toMatch(/^0 SNMP packets input/);
  });

  it('refuses what is incomplete or unknown', async () => {
    const { fw } = await lab();
    for (const line of [
      'snmp-server host dmz 10.0.1.20', 'snmp-server host inside 10.0.1.20 version 3 nobody', 'snmp-server user bob nogroup v3', `snmp-server community ${'x'.repeat(33)}`,
      'snmp-server enable traps weather', 'snmp-server group g v2c', 'snmp-server listen-port 0',
    ]) expect(await type(fw, line), line).toMatch(REFUSED);
  });
});
