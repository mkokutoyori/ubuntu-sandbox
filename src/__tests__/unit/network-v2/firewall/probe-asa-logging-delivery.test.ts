/*
 * Probe: what the ASA does with its syslog messages beyond the buffer and a plain collector: the log buffer sent to an FTP
 * server when it wraps, messages sent by e-mail, a collector reached over TLS, and collectors with an IPv6 address.
 * Authority: official_docs/cisco/asa, command reference (logging ftp-bufferwrap, logging ftp-server, logging from-address,
 * logging recipient-address, logging mail, logging host, smtp-server, ftp mode passive).
 * On the previous sources 14 of the 15 cases fall; the one that passes is the witness, which only needs the lab.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters } from '@/network/core/types';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { AsaShell } from '@/network/devices/firewall/vendors/asa/AsaShell';
import { answered } from '../../../support/interactionPlan';
import { restoreProductionDefaults } from '../../../support/productionDefaults';

let clock: VirtualTimeScheduler;

interface Cli { executeCommand(line: string): Promise<string> }

async function type(device: Cli, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

async function pastDuplicateAddressDetection(): Promise<void> {
  clock.advance(5000);
  await new Promise((resolve) => { setImmediate(resolve); });
}

const REFUSED = /ERROR: %|% Invalid|% Incomplete/;
const LOGGING = ['logging enable', 'logging buffered debugging'];

beforeEach(() => {
  restoreProductionDefaults();
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
});

async function lab() {
  const fw = new AsaFirewall('firewall-cisco', 'HQ', 0, 0);
  const server = new LinuxServer('linux-server', 'SRV', 0, 0);
  server.powerOn();
  new Cable('out').connect(fw.getPort('GigabitEthernet0/1')!, server.getPort('eth0')!);
  await type(server, 'sudo ip addr add 203.0.113.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip -6 addr add 2001:db8::10/64 dev eth0');
  await type(fw, 'enable', 'configure terminal', 'interface GigabitEthernet0/1', 'nameif outside', 'ip address 203.0.113.1 255.255.255.0', 'ipv6 address 2001:db8::1/64', 'no shutdown', 'exit');
  const root = async (command: string): Promise<string> => {
    const machine = server as unknown as { executor: { runAsUser<T>(user: string, work: () => Promise<T>): Promise<T> } };
    return String(await machine.executor.runAsUser('root', () => server.executeCommand(command))).trim();
  };
  return { fw, server, root };
}

interface Disk { writeFile(path: string, text: string, uid: number, gid: number, umask: number): boolean }
const filesOf = (server: LinuxServer): Disk => (server as unknown as { executor: { vfs: Disk } }).executor.vfs;

const CONFIGURED = async (fw: AsaFirewall): Promise<string> => type(fw, 'show running-config logging');

describe('the FTP server of the log buffer', () => {
  const ftpLab = async () => {
    const built = await lab();
    await built.root('apt install -y vsftpd');
    await built.root("sed -i 's/^#write_enable=YES/write_enable=YES/' /etc/vsftpd.conf; systemctl restart vsftpd");
    await built.root("useradd -m logs; echo 'logs:s3cret' | chpasswd; mkdir -p /home/logs/asa; chown logs:logs /home/logs/asa");
    return built;
  };

  it('witness: the lab carries traffic', async () => {
    const { fw } = await lab();
    expect(await type(fw, 'ping 203.0.113.10')).toContain('100 percent');
  });

  for (const [mode, line] of [['passive', 'ftp mode passive'], ['active', 'no ftp mode passive']] as const) {
    it(`receives the buffer in a dated file each time it wraps, ${mode} mode`, async () => {
      const { fw, root } = await ftpLab();
      await type(fw, line, ...LOGGING, 'logging ftp-server 203.0.113.10 /asa logs s3cret', 'logging ftp-bufferwrap', 'end');
      expect(await root('ls /home/logs/asa')).toBe('');
      for (let at = 0; at < 80; at++) await type(fw, 'show version');
      await fw.logDeliveries();
      const [first] = (await root('ls /home/logs/asa')).split(/\s+/);
      expect(first).toMatch(/^LOG-\d{4}-\d\d-\d\d-\d{6}\.TXT$/);
      const sent = await root(`cat /home/logs/asa/${first}`);
      expect(sent).toContain("%ASA-7-111009: User 'enable_15' executed cmd: show version");
      expect(sent.length).toBeGreaterThan(3500);
    });
  }

  it('gets nothing with a wrong password, and the buffer goes on', async () => {
    const { fw, root } = await ftpLab();
    await type(fw, ...LOGGING, 'logging ftp-server 203.0.113.10 /asa logs wrong', 'logging ftp-bufferwrap', 'end');
    for (let at = 0; at < 80; at++) await type(fw, 'show version');
    await fw.logDeliveries();
    expect(await root('ls /home/logs/asa')).toBe('');
    expect(await type(fw, 'show logging')).toContain('111009');
  });

  it('hides the password in the views and in the message that records the command', async () => {
    const { fw } = await lab();
    await type(fw, ...LOGGING, 'logging ftp-server 203.0.113.10 /asa logs 0 s3cret');
    expect(await CONFIGURED(fw)).toContain('logging ftp-server 203.0.113.10 /asa logs *****');
    const log = await type(fw, 'show logging');
    expect(log).toContain("executed the 'logging ftp-server 203.0.113.10 /asa logs *****' command");
    expect(log).not.toContain('s3cret');
    await type(fw, 'no logging ftp-server');
    expect(await CONFIGURED(fw)).not.toContain('ftp-server');
  });
});

describe('messages by e-mail', () => {
  const mailLab = async (...lines: string[]) => {
    const built = await lab();
    await built.root('useradd -m ops; useradd -m chief');
    await built.root('postconf -e "mydestination = example.com, localhost"');
    await built.root('systemctl restart postfix');
    await type(built.fw, 'logging enable', 'logging mail critical', 'logging from-address asa@example.com', ...lines);
    return { ...built, box: async (user: string) => { await built.fw.logDeliveries(); return built.root(`cat /var/mail/${user} 2>/dev/null`); } };
  };
  const RAISE = ['logging message 111008 level 2', 'names'];

  it('carry the message in the subject, from the configured sender', async () => {
    const { fw, box } = await mailLab('logging recipient-address ops@example.com', 'smtp-server 203.0.113.10');
    await type(fw, ...RAISE);
    const mail = await box('ops');
    expect(mail).toContain("Subject: %ASA-2-111008: User 'enable_15' executed the 'names' command.");
    expect(mail).toMatch(/^From: asa@example\.com/m);
  });

  it('reach each recipient up to its own level, which overrides the one of logging mail', async () => {
    const { fw, box } = await mailLab('logging recipient-address ops@example.com level critical', 'logging recipient-address chief@example.com level notifications', 'smtp-server 203.0.113.10');
    await type(fw, 'names');
    expect(await box('chief')).toContain("executed the 'names' command");
    expect(await box('ops')).toBe('');
  });

  it('go to the backup server when the primary does not answer, through the named interface', async () => {
    const { fw, box } = await mailLab('logging recipient-address ops@example.com', 'smtp-server 203.0.113.77 outside 203.0.113.10');
    await type(fw, ...RAISE);
    expect(await box('ops')).toContain('111008');
  });

  it('stay here without `logging mail`, or when the server is not behind the interface named', async () => {
    const { fw, box } = await mailLab('logging recipient-address ops@example.com', 'interface GigabitEthernet0/0', 'nameif inside', 'ip address 10.0.1.1 255.255.255.0', 'exit', 'smtp-server inside 203.0.113.10');
    await type(fw, ...RAISE);
    expect(await box('ops')).toBe('');
    await type(fw, 'no logging mail', 'smtp-server outside 203.0.113.10', 'names');
    expect(await box('ops')).toBe('');
    await type(fw, 'logging mail critical', 'names');
    expect(await box('ops')).toContain('111008');
  });

  it('take five recipients and come back in the configuration', async () => {
    const { fw } = await lab();
    const lines = [1, 2, 3, 4, 5].map((at) => `logging recipient-address a${at}@example.com level errors`);
    await type(fw, 'logging from-address asa@example.com', ...lines.map((line) => line.replace(' level errors', '')), 'smtp-server outside 203.0.113.10 203.0.113.11');
    expect(await type(fw, 'logging recipient-address a6@example.com')).toMatch(REFUSED);
    expect((await CONFIGURED(fw)).split('\n')).toEqual(['logging from-address asa@example.com', ...lines]);
    expect(await type(fw, 'show running-config smtp-server')).toBe('smtp-server outside 203.0.113.10 203.0.113.11');
    await type(fw, 'no logging recipient-address a1@example.com', 'no smtp-server');
    expect(await CONFIGURED(fw)).not.toContain('a1@');
    expect(await type(fw, 'show running-config smtp-server')).toBe('');
    for (const line of ['logging from-address nobody', 'smtp-server', 'smtp-server 10.0.0.1 10.0.0.2 10.0.0.3', 'logging recipient-address a1@example.com level 9']) expect(await type(fw, line), line).toMatch(REFUSED);
  });
});

describe('a collector over TLS', () => {
  const PKI = '/etc/pki/lab';
  const tlsLab = async () => {
    const built = await lab();
    const { root, fw } = built;
    await root(`mkdir -p ${PKI}`);
    await root(`cd ${PKI} && openssl req -x509 -newkey rsa:2048 -keyout ca.key -out ca.crt -days 365 -nodes -subj "/CN=Lab CA" -addext "basicConstraints=critical,CA:TRUE"`);
    await root(`cd ${PKI} && openssl req -new -newkey rsa:2048 -nodes -keyout srv.key -out srv.csr -subj "/CN=central.lab"`);
    await root(`cd ${PKI} && openssl x509 -req -in srv.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out srv.crt -days 30`);
    const files = filesOf(built.server);
    files.writeFile('/usr/lib/x86_64-linux-gnu/rsyslog/lmnsd_gtls.so', '', 0, 0, 0o022);
    files.writeFile('/etc/rsyslog.d/60-tls.conf', `global(DefaultNetstreamDriver="gtls" DefaultNetstreamDriverCAFile="${PKI}/ca.crt" DefaultNetstreamDriverCertFile="${PKI}/srv.crt" DefaultNetstreamDriverKeyFile="${PKI}/srv.key")\nmodule(load="imtcp" StreamDriver.Name="gtls" StreamDriver.Mode="1" StreamDriver.AuthMode="anon")\ninput(type="imtcp" port="6514")\n`, 0, 0, 0o022);
    await root('systemctl restart rsyslog');
    const wire: string[] = [];
    fw.attachCapture(({ direction, frame }) => { if (direction === 'out') wire.push(JSON.stringify((frame.payload as { payload?: { payload?: unknown } }).payload?.payload ?? '')); }, 'GigabitEthernet0/1');
    return { ...built, wire, authority: await root(`cat ${PKI}/ca.crt`) };
  };
  const SECURE = 'logging host outside 203.0.113.10 tcp/6514 secure';

  it('is refused while no trustpoint holds the authority, then receives the messages unreadable on the wire', async () => {
    const { fw, root, wire, authority } = await tlsLab();
    await type(fw, 'logging enable', 'logging trap informational', SECURE, 'names');
    expect(await root('grep -c 111008 /var/log/syslog')).toBe('0');
    expect(await type(fw, 'show logging setting')).toContain('Permit-hostdown logging: disabled-blocking');
    await type(fw, `no ${SECURE}`, 'crypto ca trustpoint LAB', 'enrollment terminal', 'exit');
    const shell = new AsaShell(fw);
    for (const line of ['enable', 'configure terminal']) shell.execute(line);
    expect((await answered(shell.interactionPlanFor('crypto ca authenticate LAB'), authority, 'yes')).join('\n')).toContain('Trustpoint CA certificate accepted.');
    await type(fw, SECURE, 'names');
    expect(await root('cat /var/log/syslog')).toContain("executed the 'names' command");
    expect(await type(fw, 'show logging setting')).toContain('Permit-hostdown logging: disabled\n');
    expect(wire.length).toBeGreaterThan(5);
    expect(wire.join('\n')).not.toContain('111008');
  });

  it('goes with TCP only, and stays in the configuration', async () => {
    const { fw } = await lab();
    for (const line of ['logging host outside 203.0.113.10 secure', 'logging host outside 203.0.113.10 udp/1514 secure', `${SECURE} reference-identity ID`]) expect(await type(fw, line), line).toMatch(REFUSED);
    await type(fw, SECURE);
    expect(await CONFIGURED(fw)).toBe('logging host outside 203.0.113.10 6/6514 secure');
    await type(fw, `no ${SECURE}`);
    expect(await CONFIGURED(fw)).toBe('');
  });
});

describe('a collector with an IPv6 address', () => {
  beforeEach(() => {
    clock = new VirtualTimeScheduler();
    __setDefaultScheduler(clock);
  });

  const collecting = async (config: string) => {
    const built = await lab();
    filesOf(built.server).writeFile('/etc/rsyslog.d/10-net.conf', config, 0, 0, 0o022);
    await built.root('systemctl restart rsyslog');
    await pastDuplicateAddressDetection();
    return built;
  };

  it('receives the messages by UDP', async () => {
    const { fw, root } = await collecting('module(load="imudp")\ninput(type="imudp" port="514")\n');
    await type(fw, 'logging enable', 'logging trap informational', 'logging host outside 2001:DB8:0::10', 'names');
    expect(await root('cat /var/log/syslog')).toContain("executed the 'names' command");
    expect(await CONFIGURED(fw)).toContain('logging host outside 2001:db8::10');
    expect(await type(fw, 'show logging setting')).toMatch(/Logging to outside 2001:db8::10, UDP TX:[1-9]\d* errors: 0 {2}dropped: 0/);
  });

  it('receives them by TCP', async () => {
    const { fw, root } = await collecting('module(load="imtcp")\ninput(type="imtcp" port="1470")\n');
    await type(fw, 'logging enable', 'logging trap informational', 'logging host outside 2001:db8::10 tcp', 'names');
    expect(await root('cat /var/log/syslog')).toContain("executed the 'names' command");
  });

  it('counts as dropped behind another interface', async () => {
    const { fw, root } = await collecting('module(load="imudp")\ninput(type="imudp" port="514")\n');
    await type(fw, 'interface GigabitEthernet0/0', 'nameif inside', 'ip address 10.0.1.1 255.255.255.0', 'exit', 'logging enable', 'logging trap informational', 'logging host inside 2001:db8::10', 'names');
    expect(await root('grep -c 111008 /var/log/syslog')).toBe('0');
    expect(await type(fw, 'show logging setting')).toMatch(/inside 2001:db8::10, UDP TX:0 errors: 0 {2}dropped: [1-9]/);
  });
});
