/*
 * Users of the traffic that crosses the ASA: HTTP challenge, one authentication for every service, authorization by TACACS+, accounting
 * by RADIUS. Authority: ASA command reference (aaa authentication|authorization|accounting match, auth-prompt, timeout uauth,
 * show uauth, clear uauth). Before the change the commands were refused: every case falls but the witness (the page without any rule).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { CLIENTS_CONF_PATH } from '@/network/devices/linux/freeradius/RadiusdService';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { attr, type RadiusAttribute } from '@/network/radius/types';
import { ALTIGA_PRIVILEGE_LEVEL, ALTIGA_VENDOR_ID } from '@/network/radius/dictionary';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { VtyInteraction } from '@/shell/interaction/VtyInteraction';
import { importTopology, exportTopology } from '@/store/topologySerializer';

interface Cli { executeCommand(line: string): Promise<string> }

const REFUSED = /ERROR: %/;
const REJECTED = /Permission denied/;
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

const TACACS = ['aaa-server TAC protocol tacacs+', 'aaa-server TAC (inside) host 10.0.1.30 tac-secret', 'exit'];
const RADIUS = ['aaa-server RAD protocol radius', 'aaa-server RAD (inside) host 10.0.1.21', 'key testing123', 'authentication-port 1812', 'accounting-port 1813', 'exit'];
const WEB = 'http://10.0.2.10/';
const REFUSED_LINE = /ERROR: %/;

async function lab(...settings: string[]) {
  const fw = new AsaFirewall('firewall-cisco', 'HQ', 0, 0);
  const lan = new GenericSwitch('switch-generic', 'LAN', 8, 0, 0);
  const pc = new LinuxPC('linux-pc', 'PC', 0, 0);
  const web = new LinuxServer('linux-server', 'WEB', 0, 0);
  const radius = new LinuxServer('linux-server', 'AAA1', 0, 0);
  const acs = new CiscoRouter('ACS');
  [fw.getPort('GigabitEthernet0/0')!, pc.getPort('eth0')!, radius.getPort('eth0')!, acs.getPort('GigabitEthernet0/0')!].forEach((port, at) => new Cable(`l${at}`).connect(port, lan.getPort(`eth${at}`)!));
  new Cable('w').connect(fw.getPort('GigabitEthernet0/1')!, web.getPort('eth0')!);
  for (const [host, ip, via] of [[pc, '10.0.1.10', '10.0.1.1'], [radius, '10.0.1.21', '10.0.1.1'], [web, '10.0.2.10', '10.0.2.1']] as const) await type(host, `sudo ip addr add ${ip}/24 dev eth0`, 'sudo ip link set eth0 up', `sudo ip route add default via ${via}`);
  await type(web, 'sudo apt install -y nginx', 'sudo systemctl start nginx');
  await type(acs, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 10.0.1.30 255.255.255.0', 'no shutdown', 'end');
  (radius as unknown as { executor: { vfs: { writeFile(path: string, content: string, uid: number, gid: number, umask: number): void } } })
    .executor.vfs.writeFile(CLIENTS_CONF_PATH, 'client firewall {\n  ipaddr = 10.0.1.1\n  secret = testing123\n}\n', 0, 0, 0o022);
  radius.getRadiusd().restart();
  radius.getRadiusServer().addUser('dora', 'Remote2026!');
  acs.getTacacsServer().setSharedSecret('tac-secret');
  acs.getTacacsServer().setEnabled(true);
  acs.getTacacsServer().addUser('tina', 'Tacacs2026!', 1, ['http 10.0.2.10']);
  await type(fw, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'nameif inside', 'ip address 10.0.1.1 255.255.255.0', 'no shutdown', 'interface GigabitEthernet0/1', 'nameif outside', 'ip address 10.0.2.1 255.255.255.0', 'no shutdown', 'exit',
    'policy-map global_policy', 'class inspection_default', 'inspect icmp', 'exit', 'exit', 'username local1 password Local2026! privilege 2', 'access-list USERS extended permit ip any4 any4', ...settings);
  const curl = (options = ''): Promise<string> => meanwhile(pc.executeCommand(`curl -s -m 20 -i ${options} ${WEB}`));
  const pings = async (): Promise<boolean> => (await meanwhile(pc.executeCommand('ping -c 1 -W 1 10.0.2.10'))).includes(' 0% packet loss');
  return { fw, pc, web, radius, acs, curl, pings };
}

const LOCAL = 'aaa authentication match USERS inside LOCAL';

describe('authentication of the traffic', () => {
  it('witness: the page answers without any rule', async () => {
    const { curl, pings } = await lab();
    expect(await curl()).toContain('200 OK');
    expect(await pings()).toBe(true);
  });

  it('challenges the browser, then lets the user use every service', async () => {
    const { fw, curl, pings } = await lab(LOCAL);
    expect(await pings()).toBe(false);
    const challenge = await curl();
    expect(challenge).toMatch(/^HTTP\/1\.1 401 Unauthorized\r?\nWWW-Authenticate: Basic realm="HTTP Authentication"/i);
    expect(await curl('-u local1:nope')).toContain('401 Unauthorized');
    expect(await type(fw, 'show uauth')).toMatch(/Authenticated Users +0 +0\nAuthen In Progress +0 +1$/);
    const sent = await curl('-L -u local1:Local2026!');
    expect(sent).toMatch(/302 Found/);
    expect(sent).toContain(`Location: ${WEB}`);
    expect(sent).toContain('200 OK');
    expect(await pings()).toBe(true);
    expect(await curl()).toContain('200 OK');
    expect(await type(fw, 'show uauth')).toMatch(/Authenticated Users +1 +1\nAuthen In Progress +0 +1\nuser 'local1' at 10\.0\.1\.10, authenticated \(idle for 0:00:\d\d\)\n {3}absolute {3}timeout: 0:05:00\n {3}inactivity timeout: 0:00:00$/);
  });

  it('forgets the user on demand and when the time is over', async () => {
    const { fw, curl, pings } = await lab(LOCAL, 'timeout uauth 0:1:00 absolute');
    await curl('-L -u local1:Local2026!');
    await type(fw, 'clear uauth local1');
    expect(await pings()).toBe(false);
    await curl('-L -u local1:Local2026!');
    expect(await pings()).toBe(true);
    clock.advance(61_000);
    expect(await pings()).toBe(false);
  });

  it('asks the RADIUS server, and spares what the list does not permit', async () => {
    const { fw, curl, pings } = await lab(...RADIUS, 'access-list WEB extended permit tcp any4 any4 eq www', 'aaa authentication match WEB inside RAD', 'auth-prompt prompt Reserved area');
    expect(await pings()).toBe(true);
    expect(await curl()).toContain('realm="Reserved area"');
    expect(await curl('-L -u dora:Remote2026!')).toContain('200 OK');
    expect(await type(fw, 'show aaa-server RAD')).toMatch(/Number of accepts +1/);
  });
});

describe('authorization and accounting of the traffic', () => {
  it('admits only the services TACACS+ gives to the user', async () => {
    const { curl, pings } = await lab(...TACACS, 'aaa authentication match USERS inside TAC', 'aaa authorization match USERS inside TAC');
    expect(await curl('-L -u tina:Tacacs2026!')).toContain('200 OK');
    expect(await pings()).toBe(false);
  });

  it('sends the start and the stop of each connection, with its bytes', async () => {
    const { curl, radius } = await lab(...RADIUS, LOCAL, 'access-list WEB extended permit tcp any4 any4 eq www', 'aaa accounting match WEB inside RAD');
    await curl('-L -u local1:Local2026!');
    await meanwhile(new Promise<void>((resolve) => { clock.setTimeout(resolve, 125_000); }));
    const records = await type(radius, 'sudo cat /var/log/freeradius/radacct/10.0.1.1/detail-*');
    expect(records).toMatch(/User-Name = "local1"/);
    expect(records).toMatch(/Acct-Status-Type = Start/);
    expect(records).toMatch(/Acct-Status-Type = Stop[\s\S]*Acct-Input-Octets = [1-9]\d*/);
  });
});

describe('configuration', () => {
  it('renders, refuses and clears its lines', async () => {
    const { fw } = await lab(...RADIUS, ...TACACS, 'access-list STD standard permit any4', LOCAL, 'aaa accounting match USERS inside RAD', 'aaa authorization match USERS inside TAC', 'auth-prompt prompt Reserved area');
    const shown = async (): Promise<string[]> => (await type(fw, 'show running-config')).split('\n').filter((line) => /^aaa \w+ match|^auth-prompt/.test(line));
    expect(await shown()).toEqual([LOCAL, 'aaa accounting match USERS inside RAD', 'aaa authorization match USERS inside TAC', 'auth-prompt prompt Reserved area ']);
    for (const line of ['aaa authentication match STD inside LOCAL', 'aaa authentication match NONE inside LOCAL', 'aaa authentication match USERS dmz LOCAL', 'aaa authorization match USERS inside RAD', 'no aaa-server RAD protocol radius']) expect(await type(fw, line), line).toMatch(REFUSED_LINE);
    await type(fw, 'clear configure aaa');
    expect(await shown()).toEqual([]);
  });
});
