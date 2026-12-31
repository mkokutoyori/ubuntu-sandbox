/*
 * AAA servers on the ASA: RADIUS and TACACS+ groups, failover between servers and to LOCAL, authorization, accounting.
 * Authority: ASA command reference (aaa-server, aaa-server host, aaa-server active|fail, aaa authentication console,
 * aaa authorization command|exec, aaa accounting command|console, the host and group settings, test aaa-server,
 * show aaa-server), the syslog list by severity (113xxx, 605004, 605005, 611101, 611102, 110002), and the FreeRADIUS
 * dictionary for CVPN3000-Privilege-Level (vendor 3076, type 220). The servers answer over the cable.
 * On the previous sources 20 of the 24 cases fall. Pass either way: the witness, the two TACACS+ and RADIUS cases that end
 * in a refusal (a rejection is final, a wrong key), and the list of refused lines.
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

const RADIUS = [
  'aaa-server RAD protocol radius', 'aaa-server RAD (inside) host 10.0.1.21', 'key testing123', 'authentication-port 1812', 'accounting-port 1813', 'exit',
];
const TACACS = ['aaa-server TAC protocol tacacs+', 'aaa-server TAC (inside) host 10.0.1.30 tac-secret', 'exit'];
const PRIVILEGE = (level: number): RadiusAttribute => attr('vendor-specific', level, { id: ALTIGA_VENDOR_ID, type: ALTIGA_PRIVILEGE_LEVEL });

async function lab(...settings: string[]) {
  const fw = new AsaFirewall('firewall-cisco', 'HQ', 0, 0);
  const lan = new GenericSwitch('switch-generic', 'LAN', 8, 0, 0);
  const pc = new LinuxPC('linux-pc', 'PC', 0, 0);
  const first = new LinuxServer('linux-server', 'AAA1', 0, 0);
  const second = new LinuxServer('linux-server', 'AAA2', 0, 0);
  const acs = new CiscoRouter('ACS');
  const cables: Record<string, Cable> = {};
  const plug = (name: string, a: { getPort(n: string): unknown }, port: string, slot: number): void => {
    cables[name] = new Cable(name);
    cables[name].connect(a.getPort(port) as never, lan.getPort(`eth${slot}`)!);
  };
  plug('fw', fw, 'GigabitEthernet0/0', 0); plug('pc', pc, 'eth0', 1); plug('first', first, 'eth0', 2); plug('second', second, 'eth0', 3); plug('acs', acs, 'GigabitEthernet0/0', 4);
  for (const [host, ip] of [[pc, '10.0.1.10'], [first, '10.0.1.21'], [second, '10.0.1.22']] as const) await type(host, `sudo ip addr add ${ip}/24 dev eth0`, 'sudo ip link set eth0 up');
  await type(acs, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 10.0.1.30 255.255.255.0', 'no shutdown', 'end');
  for (const server of [first, second]) {
    (server as unknown as { executor: { vfs: { writeFile(path: string, content: string, uid: number, gid: number, umask: number): void } } })
      .executor.vfs.writeFile(CLIENTS_CONF_PATH, 'client firewall {\n  ipaddr = 10.0.1.1\n  secret = testing123\n}\n', 0, 0, 0o022);
    server.getRadiusd().restart();
    server.getRadiusServer().addUser('dora', 'Remote2026!');
  }
  acs.getTacacsServer().setSharedSecret('tac-secret');
  acs.getTacacsServer().setEnabled(true);
  acs.getTacacsServer().addUser('tina', 'Tacacs2026!', 1);
  acs.getTacacsServer().addUser('limited', 'Tacacs2026!', 1, ['show curpriv', 'enable']);
  await type(fw, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'nameif inside', 'ip address 10.0.1.1 255.255.255.0', 'no shutdown', 'exit',
    'ssh 10.0.1.0 255.255.255.0 inside', 'telnet 10.0.1.0 255.255.255.0 inside', 'username local1 password Local2026! privilege 15', 'logging enable', 'logging buffered debugging', 'logging buffer-size 65536', ...settings);
  const ssh = (user: string, password: string, command = 'show curpriv'): Promise<string> => meanwhile(pc.executeCommand(`ssh ${user}@10.0.1.1 "${command}"`, `${password}\n`));
  return { fw, pc, first, second, acs, cables, ssh };
}

const messages = async (fw: AsaFirewall): Promise<string> => {
  fw.getShell().openAs('');
  fw.getShell().openAtPrivilegedExec();
  return fw.getShell().execute('show logging');
};

async function dialogue(shell: ReturnType<AsaFirewall['getShell']>, line: string, ...answers: string[]): Promise<string> {
  const vty = new VtyInteraction({ shell, device: null, run: (text) => { const out = shell.execute(text); return shell.takePendingAsync() ?? out; }, settle: (out) => out });
  let said = await meanwhile(Promise.resolve(vty.execute(line)));
  for (const answer of answers) said += `\n${await meanwhile(vty.handleInput(answer))}`;
  return said;
}

const sessionOf = (fw: AsaFirewall, user: string) => (fw as unknown as { createManagementCli(user: string, origin: string): ReturnType<AsaFirewall['getShell']> }).createManagementCli(user, 'ssh');

describe('RADIUS logins', () => {
  it('witness: the local database lets its user in', async () => {
    const { ssh } = await lab('aaa authentication ssh console LOCAL');
    expect(await ssh('local1', 'Local2026!')).toContain('Username : local1');
  });

  it('a user known to the server alone comes in, with the right password only', async () => {
    const { fw, ssh } = await lab(...RADIUS, 'aaa authentication ssh console RAD');
    expect(await ssh('dora', 'Remote2026!')).toContain('Username : dora');
    expect(await ssh('dora', 'wrong')).toMatch(REJECTED);
    const log = await messages(fw);
    expect(log).toContain('%ASA-6-113004: AAA user authentication Successful: server = 10.0.1.21, User = dora');
    expect(log).toContain('%ASA-6-113008: AAA transaction status ACCEPT: user = dora');
    expect(log).toContain('%ASA-6-113005: AAA user authentication Rejected: reason = AAA failure: server = 10.0.1.21, User = *****: user IP = 10.0.1.10');
    expect(log).toMatch(/%ASA-6-605005: Login permitted from 10\.0\.1\.10\/\d+ to inside:10\.0\.1\.1\/ssh for user "dora"/);
    expect(log).toMatch(/%ASA-6-605004: Login denied from 10\.0\.1\.10\/\d+ to inside:10\.0\.1\.1\/ssh for user "\*{5}"/);
  });

  it('a rejection is final: the local database is not asked', async () => {
    const { ssh, first } = await lab(...RADIUS, 'aaa authentication ssh console RAD LOCAL');
    first.getRadiusServer().addUser('local1', 'Other2026!');
    expect(await ssh('local1', 'Local2026!')).toMatch(REJECTED);
  });

  it('the exchange crosses the cable, on the ports of the configuration', async () => {
    const { fw, ssh } = await lab(...RADIUS, 'aaa authentication ssh console RAD');
    const ports: number[] = [];
    fw.attachCapture(({ direction, frame }) => {
      const udp = (frame.payload as { payload?: { type?: string; destinationPort?: number; payload?: { type?: string } } }).payload;
      if (direction === 'out' && udp?.payload?.type === 'radius') ports.push(udp.destinationPort!);
    });
    await ssh('dora', 'Remote2026!');
    expect(ports).toEqual([1812]);
  });

  it('a silent server leaves the login to LOCAL when the command says so, and to nobody otherwise', async () => {
    const without = await lab(...RADIUS, 'aaa authentication ssh console RAD');
    without.cables.first.disconnect();
    expect(await without.ssh('local1', 'Local2026!')).toMatch(REJECTED);
    const { fw, cables, ssh } = await lab(...RADIUS, 'aaa authentication ssh console RAD LOCAL');
    cables.first.disconnect();
    expect(await ssh('local1', 'Local2026!')).toContain('Username : local1');
    expect(await messages(fw)).toContain('%ASA-2-113022: AAA Marking RADIUS server 10.0.1.21 in aaa-server group RAD as FAILED');
  });

  it('the next server of the group answers when the first is silent', async () => {
    const { fw, cables, ssh } = await lab(...RADIUS, 'aaa-server RAD (inside) host 10.0.1.22', 'key testing123', 'authentication-port 1812', 'timeout 4', 'retry-interval 2', 'exit', 'aaa authentication ssh console RAD');
    cables.first.disconnect();
    expect(await ssh('dora', 'Remote2026!')).toContain('Username : dora');
    const view = await type(fw, 'end', 'show aaa-server RAD');
    expect(view).toMatch(/Server Address: 10\.0\.1\.21\nServer port: 1812\nServer status: FAILED\. Server disabled at \d\d:\d\d:\d\d UTC/);
    expect(view).toMatch(/Server Address: 10\.0\.1\.22\nServer port: 1812\nServer status: ACTIVE\. Last transaction \(success\) at/);
  });

  it('a closed port fails the server at once', async () => {
    const { fw } = await lab('aaa-server RAD protocol radius', 'aaa-server RAD (inside) host 10.0.1.21 testing123', 'exit', 'aaa authentication ssh console RAD LOCAL');
    const before = clock.now();
    expect(await fw.administrators().authenticate('ssh', 'local1', 'Local2026!', '10.0.1.10')).toMatchObject({ user: 'local1' });
    expect(clock.now()).toBe(before);
  });
});

describe('failed servers come back', () => {
  const state = async (fw: AsaFirewall): Promise<string> => /Server status: (\w+)/.exec(await type(fw, 'show aaa-server RAD'))![1];

  it('after the deadtime in depletion mode, the group being asleep until then', async () => {
    const { fw, cables, ssh } = await lab(...RADIUS, 'aaa-server RAD protocol radius', 'reactivation-mode depletion deadtime 5', 'exit', 'aaa authentication ssh console RAD LOCAL', 'end');
    cables.first.disconnect();
    await ssh('local1', 'Local2026!');
    clock.advance(4 * 60_000);
    expect(await state(fw)).toBe('FAILED');
    clock.advance(60_000);
    expect(await state(fw)).toBe('ACTIVE');
  });

  it('after 30 seconds in timed mode', async () => {
    const { fw, cables, ssh } = await lab(...RADIUS, 'aaa-server RAD protocol radius', 'reactivation-mode timed', 'max-failed-attempts 1', 'exit', 'aaa authentication ssh console RAD LOCAL', 'end');
    cables.first.disconnect();
    await ssh('local1', 'Local2026!');
    expect(await state(fw)).toBe('FAILED');
    clock.advance(30_000);
    expect(await state(fw)).toBe('ACTIVE');
  });

  it('by hand, and the view says who did it', async () => {
    const { fw } = await lab(...RADIUS, 'end', 'aaa-server RAD fail host 10.0.1.21');
    expect(await type(fw, 'show aaa-server RAD')).toContain('Server status: FAILED (admin initiated). Server disabled at');
    await type(fw, 'aaa-server RAD active host 10.0.1.21');
    expect(await type(fw, 'show aaa-server RAD')).toContain('Server status: ACTIVE (admin initiated). Last transaction at Unknown');
  });
});

describe('what the user may do', () => {
  const EXEC = [...RADIUS, 'aaa authentication ssh console RAD', 'aaa authentication enable console RAD', 'aaa authorization exec authentication-server auto-enable'];

  it('Service-Type decides who enters', async () => {
    const { first, ssh } = await lab(...EXEC);
    first.getRadiusServer().addUser('outbound', 'Remote2026!', [attr('service-type', 5)]);
    first.getRadiusServer().addUser('admin', 'Remote2026!', [attr('service-type', 6)]);
    expect(await ssh('outbound', 'Remote2026!')).toMatch(REJECTED);
    expect(await ssh('admin', 'Remote2026!')).toContain('Username : admin');
  });

  it('auto-enable opens privileged EXEC at the level the server gives', async () => {
    const { first, ssh } = await lab(...EXEC);
    first.getRadiusServer().addUser('admin', 'Remote2026!', [attr('service-type', 6), PRIVILEGE(15)]);
    expect(await ssh('admin', 'Remote2026!')).toMatch(/Current privilege level : 15\s+Current Mode\/s : P_PRIV/);
  });

  it('a NAS prompt user cannot enable, an administrative one can', async () => {
    const { fw, first } = await lab(...EXEC);
    first.getRadiusServer().addUser('prompt', 'Remote2026!', [attr('service-type', 7)]);
    first.getRadiusServer().addUser('admin', 'Remote2026!', [attr('service-type', 6)]);
    for (const [user, prompt] of [['prompt', 'HQ>'], ['admin', 'HQ#']]) {
      await fw.administrators().authenticate('ssh', user, 'Remote2026!', '10.0.1.10');
      const shell = sessionOf(fw, user);
      await dialogue(shell, 'enable', 'Remote2026!');
      expect(shell.getPrompt(), user).toBe(prompt);
    }
  });

  it('a local user has its own service type', async () => {
    const { fw, ssh } = await lab('aaa authentication ssh console LOCAL', 'aaa authorization exec LOCAL', 'username vpn password Local2026!', 'username vpn attributes', 'service-type remote-access', 'exit');
    expect(await ssh('vpn', 'Local2026!')).toMatch(REJECTED);
    expect(await ssh('local1', 'Local2026!')).toContain('Username : local1');
    expect(await type(fw, 'show running-config username')).toMatch(/username vpn attributes\n service-type remote-access/);
  });
});

describe('TACACS+', () => {
  const GATE = [...TACACS, 'aaa authentication ssh console TAC', 'aaa authentication enable console TAC'];

  it('authenticates the login and the enable command', async () => {
    const { fw, ssh } = await lab(...GATE);
    expect(await ssh('tina', 'Tacacs2026!')).toContain('Username : tina');
    expect(await ssh('tina', 'no')).toMatch(REJECTED);
    const shell = sessionOf(fw, 'tina');
    expect(await dialogue(shell, 'enable', 'no', 'no', 'no')).toContain('Access denied.');
    await dialogue(shell, 'enable', 'Tacacs2026!');
    expect(shell.getPrompt()).toBe('HQ#');
    expect(shell.execute('show curpriv')).toContain('Username : tina');
  });

  it('a wrong key is a server that does not answer', async () => {
    const { ssh } = await lab('aaa-server TAC protocol tacacs+', 'aaa-server TAC (inside) host 10.0.1.30 other', 'exit', 'aaa authentication ssh console TAC');
    expect(await ssh('tina', 'Tacacs2026!')).toMatch(REJECTED);
  });

  it('authorizes each command, and falls back to LOCAL only when told', async () => {
    const { fw, cables } = await lab(...GATE, 'aaa authorization command TAC LOCAL');
    const shell = sessionOf(fw, 'limited');
    expect(await dialogue(shell, 'enable', 'Tacacs2026!')).not.toContain('Command authorization failed');
    expect(await dialogue(shell, 'show curpriv')).toContain('Username : limited');
    expect(await dialogue(shell, 'show version')).toBe('Command authorization failed');
    cables.acs.disconnect();
    expect(await dialogue(shell, 'show version')).toContain('Adaptive Security Appliance');
  });

  it('accounts for the sessions and for the commands, not for show', async () => {
    const { fw, acs, ssh } = await lab(...GATE, 'aaa accounting ssh console TAC', 'aaa accounting command TAC');
    await ssh('tina', 'Tacacs2026!');
    const shell = sessionOf(fw, 'tina');
    await dialogue(shell, 'enable', 'Tacacs2026!');
    for (const line of ['show curpriv', 'configure terminal', 'username eve password Eve2026!!', 'end']) await dialogue(shell, line);
    const log = acs.getTacacsServer().getAccountingLog();
    expect(log.filter(({ cmd, port }) => cmd === '' && port === 'ssh').map(({ user, flags }) => `${user} ${flags[0]}`)).toEqual(['tina start', 'tina stop']);
    const commands = log.map(({ cmd }) => cmd).filter(Boolean);
    expect(commands).toContain('username eve password *****');
    expect(commands).not.toContain('show curpriv');
  });
});

describe('RADIUS accounting', () => {
  it('starts and stops with the session', async () => {
    const { fw, ssh } = await lab(...RADIUS, 'aaa authentication ssh console RAD', 'aaa accounting ssh console RAD');
    const moments: unknown[] = [];
    fw.attachCapture(({ direction, frame }) => {
      const udp = (frame.payload as { payload?: { destinationPort?: number; payload?: { type?: string; code?: string; attributes?: RadiusAttribute[] } } }).payload;
      if (direction === 'out' && udp?.payload?.code === 'accounting-request') moments.push(udp.destinationPort, udp.payload.attributes?.find(({ type }) => type === 'acct-status-type')?.value);
    });
    await ssh('dora', 'Remote2026!');
    await meanwhile(new Promise((resolve) => { setImmediate(resolve); }));
    expect(moments).toEqual([1813, 1, 1813, 2]);
    expect(await type(fw, 'end', 'show aaa-server RAD')).toMatch(/Number of accounting requests\s+2\n/);
  });
});

describe('the test command and the views', () => {
  it('says what the server answered', async () => {
    const { fw, cables } = await lab(...RADIUS, 'end');
    const ask = (password: string) => meanwhile(type(fw, `test aaa-server authentication RAD host 10.0.1.21 username dora password ${password}`));
    expect(await ask('Remote2026!')).toBe('INFO: Attempting Authentication test to IP address <10.0.1.21> (timeout: 12 seconds)\nINFO: Authentication Successful');
    expect(await ask('bad')).toContain('ERROR: Authentication Rejected: AAA failure');
    cables.first.disconnect();
    expect(await ask('bad')).toContain('ERROR: Authentication Server not responding: No error');
    const view = await type(fw, 'show aaa-server RAD host 10.0.1.21');
    expect(view).toMatch(/Number of authentication requests\s+3\n/);
    expect(view).toMatch(/Number of accepts\s+1\nNumber of rejects\s+1\n/);
    expect(view).toMatch(/Number of timeouts\s+1\n/);
    await type(fw, 'clear aaa-server statistics RAD');
    expect(await type(fw, 'show aaa-server RAD')).toMatch(/Number of authentication requests\s+0\n/);
  });

  it('asks for what is missing', async () => {
    const { fw } = await lab(...RADIUS, 'end');
    expect(await dialogue(fw.getShell(), 'test aaa-server authentication RAD', '10.0.1.21', 'dora', 'Remote2026!')).toContain('INFO: Authentication Successful');
  });

  const LINES = [
    'aaa-server RAD protocol radius', ' accounting-mode simultaneous', ' reactivation-mode timed', ' max-failed-attempts 2',
    'aaa-server RAD (inside) host 10.0.1.21', ' timeout 5', ' retry-interval 2', ' key *****', ' authentication-port 1812', ' accounting-port 1813', ' message-authenticator-required',
    'aaa-server TAC protocol tacacs+', ' reactivation-mode depletion deadtime 3', 'aaa-server TAC (inside) host 10.0.1.30', ' key *****', ' server-port 4949',
  ];

  it('the configuration comes back word for word, hides the keys, and survives an export', async () => {
    const { fw } = await lab(...LINES.map((line) => line.trim().replace('*****', 'secret1')),
      'aaa authentication ssh console RAD LOCAL', 'aaa authentication enable console TAC', 'aaa authorization command TAC LOCAL', 'aaa accounting command privilege 5 TAC', 'aaa accounting ssh console RAD');
    expect((await type(fw, 'show running-config aaa-server')).split('\n')).toEqual(LINES);
    const methods = (await type(fw, 'show running-config aaa')).split('\n');
    expect(methods).toEqual(['aaa authentication enable console TAC', 'aaa authentication ssh console RAD LOCAL', 'aaa authorization command TAC LOCAL', 'aaa accounting ssh console RAD', 'aaa accounting command privilege 5 TAC']);
    const reopened = [...(await importTopology(JSON.parse(JSON.stringify(exportTopology('t', new Map([[fw.getId(), fw]]), []))))).deviceInstances.values()][0] as AsaFirewall;
    expect((await meanwhile(type(reopened, 'enable', 'show running-config aaa'))).split('\n')).toEqual(methods);
    expect(reopened.aaaServers().groups.get('RAD')?.servers[0].key).toBe('secret1');
  });

  it('a group in use stays, and what nothing evaluates is refused', async () => {
    const { fw } = await lab(...RADIUS, 'aaa authentication ssh console RAD');
    for (const line of [
      'no aaa-server RAD protocol radius', 'aaa-server L protocol kerberos', 'aaa-server RAD protocol tacacs+', 'aaa-server RAD (dmz) host 10.0.1.9', 'aaa-server NONE (inside) host 10.0.1.9',
      'aaa authentication telnet console NONE', 'aaa authorization command RAD', 'aaa accounting command RAD', 'aaa accounting ssh console NONE',
    ]) expect(await type(fw, line), line).toMatch(REFUSED);
    await type(fw, 'clear configure aaa', 'clear configure aaa-server');
    expect(await type(fw, 'show running-config aaa-server')).toBe('');
  });

  it('a packet without a route is 110002', async () => {
    const { fw, pc } = await lab();
    await type(pc, 'sudo ip route add default via 10.0.1.1');
    await meanwhile(type(pc, 'ping -c 1 -W 1 198.51.100.9'));
    expect(await messages(fw)).toMatch(/%ASA-6-110002: Failed to locate egress interface for icmp from inside:10\.0\.1\.10\/\d+ to 198\.51\.100\.9\/\d+/);
  });
});
