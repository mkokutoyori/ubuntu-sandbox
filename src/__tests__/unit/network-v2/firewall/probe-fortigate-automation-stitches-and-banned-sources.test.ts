/*
 * Probe: an automation stitch really runs. Its trigger reads the logs the FortiGate writes, its actions send a mail over SMTP, post a
 * webhook over HTTP, run a CLI script under an access profile or ban a source address; a banned source (`diagnose user banned-ip`,
 * IPS quarantine, antivirus quarantine) loses every packet. Authority: FortiOS 7.6.2 administration guide (automation stitches,
 * quarantine), 7.6.7 CLI reference (system automation-trigger, -action, -stitch), 7.6.2 log message reference for the event numbers.
 *
 * Discriminated on e75895920 with this file copied: 10 of 11 fall. The one that passes either way is the WITNESS, a disabled stitch.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, MACAddress, SubnetMask, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { SmtpServer } from '@/network/smtp/SmtpServer';
import { EICAR_SIGNATURE } from '@/network/devices/firewall/inspection/ContentInspector';

let clock: VirtualTimeScheduler;

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  Logger.reset();
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

afterEach(() => { __setDefaultScheduler(null); });

interface Host { executeCommand(command: string): Promise<string> }

async function finish(work: Promise<string>): Promise<string> {
  let output: string | null = null;
  void work.then((text) => { output = String(text); });
  for (let round = 0; output === null && round < 400; round++) {
    await new Promise<void>((resolve) => { setImmediate(resolve); });
    if (output === null && round > 3) clock.advance(50);
  }
  if (output === null) throw new Error('the command never ended');
  return output;
}

async function type(host: Host, commands: readonly string[]): Promise<string> {
  let last = '';
  for (const command of commands) last = await finish(host.executeCommand(command));
  return last;
}

async function settle(ms = 0): Promise<void> {
  for (let turn = 0; turn < 20; turn++) await Promise.resolve();
  if (ms > 0) clock.advance(ms);
  for (let turn = 0; turn < 60; turn++) await Promise.resolve();
}

interface Mail { readonly from: string; readonly to: readonly string[]; readonly raw: string }

async function lab(): Promise<{ fgt: FortiGate; pc: LinuxPC; server: LinuxServer; mails: Mail[] }> {
  const fgt = new FortiGate('firewall-fortinet', 'FGT-01', 0, 0);
  const pc = new LinuxPC('linux-pc', 'PC', 200, 0);
  const server = new LinuxServer('linux-server', 'SRV', 400, 0);
  for (const device of [fgt, pc, server]) device.powerOn();
  new Cable('a').connect(pc.getPort('eth0')!, fgt.getPort('port1')!);
  new Cable('b').connect(server.getPort('eth0')!, fgt.getPort('port2')!);
  await type(fgt, [
    'config system interface',
    'edit port1', 'set mode static', 'set ip 192.168.10.1 255.255.255.0', 'set allowaccess ping ssh', 'next',
    'edit port2', 'set mode static', 'set ip 172.16.10.1 255.255.255.0', 'set allowaccess ping', 'next', 'end',
    'config firewall policy', 'edit 1', 'set srcintf port1', 'set dstintf port2', 'set srcaddr all', 'set dstaddr all',
    'set action accept', 'set schedule always', 'set service ALL', 'set logtraffic all', 'next', 'end',
  ]);
  pc.getPort('eth0')!.configureIP(new IPAddress('192.168.10.10'), new SubnetMask('255.255.255.0'));
  pc.setDefaultGateway(new IPAddress('192.168.10.1'));
  server.getPort('eth0')!.configureIP(new IPAddress('172.16.10.10'), new SubnetMask('255.255.255.0'));
  server.setDefaultGateway(new IPAddress('172.16.10.1'));
  const mails: Mail[] = [];
  new SmtpServer(server.getTcpStack(), { hostname: 'mail.lab' }, 25, {
    onMessageAccepted: (message) => { mails.push({ from: message.envelope.from, to: message.envelope.to, raw: message.rawMessage }); },
  }).start();
  await type(fgt, ['config system email-server', 'set server 172.16.10.10', 'set security none', 'end']);
  return { fgt, pc, server, mails };
}

const stitch = (name: string, trigger: readonly string[], actions: readonly (readonly string[])[], steps: readonly (readonly string[])[] = []): string[] => [
  'config system automation-trigger', `edit "${name}"`, ...trigger, 'next', 'end',
  'config system automation-action', ...actions.flatMap((settings, index) => [`edit "${name}-${index + 1}"`, ...settings, 'next']), 'end',
  'config system automation-stitch', `edit "${name}"`, `set trigger "${name}"`, 'config actions',
  ...actions.flatMap((_settings, index) => [`edit ${index + 1}`, `set action "${name}-${index + 1}"`, ...(steps[index] ?? []), 'next']), 'end', 'next', 'end',
];

const MAIL = ['set action-type email', 'set email-to "admin@example.com" "manager@example.com"', 'set email-subject "Admin log in failed"'];

describe('automation stitches', () => {
  it('a failed administrator login mails the log to both recipients', async () => {
    const { fgt, pc, mails } = await lab();
    await type(fgt, stitch('Admin Fail', ['set event-type event-log', 'set logid 32002'], [MAIL]));
    expect(await type(pc, ['sshpass -p mauvais ssh -o StrictHostKeyChecking=no admin@192.168.10.1 "get system status"'])).not.toContain('Version:');
    await settle(10);
    expect(mails).toHaveLength(1);
    expect(mails[0].to).toEqual(['admin@example.com', 'manager@example.com']);
    expect(mails[0].raw).toContain('Subject: Admin log in failed');
    expect(mails[0].raw).toContain('Reply-To: DoNotReply@fortinet-notifications.com');
    expect(mails[0].raw).toMatch(/logid="?0100032002"?.*user="admin".*status="failed"/s);
    expect(await type(fgt, ['execute log filter category 1', 'execute log filter field logid 0100046600', 'execute log display']))
      .toMatch(/logdesc="Automation stitch triggered" stitch="Admin Fail" trigger="Admin Fail" stitchaction="Admin Fail-1" from="log" msg="stitch:Admin Fail is triggered\."/);
  });

  it('the field filters of the trigger decide', async () => {
    const { fgt, server, mails } = await lab();
    await type(fgt, stitch('wan', [
      'set event-type event-log', 'set logid 20099', 'config fields', 'edit 1', 'set name "status"', 'set value "DOWN"', 'next',
      'edit 2', 'set name "msg"', 'set value "Link monitor: Interface port3 was turned down"', 'next', 'end',
    ], [MAIL]));
    const far = new Cable('c');
    far.connect(new LinuxPC('linux-pc', 'FAR', 0, 200).getPort('eth0')!, fgt.getPort('port3')!);
    await settle(10);
    expect(mails).toHaveLength(0);
    far.disconnect();
    await settle(10);
    expect(mails).toHaveLength(1);
    expect(server.getName()).toBe('SRV');
  });

  it('a script changes the configuration and its output feeds the next action after its delay', async () => {
    const { fgt, mails } = await lab();
    await type(fgt, stitch('nuit', ['set trigger-type scheduled', 'set trigger-frequency hourly', 'set trigger-minute 0'], [
      ['set action-type cli-script', 'set script "get system status"', 'set accprofile "super_admin"'],
      ['set action-type email', 'set email-to "admin@example.com"', 'set email-subject "etat"', 'set message "%%results%%"'],
    ], [['set required enable'], ['set delay 30']]));
    await settle(3_600_000);
    expect(mails).toHaveLength(0);
    await settle(31_000);
    expect(mails).toHaveLength(1);
    expect(mails[0].raw).toContain('Version: FortiGate-VM64-KVM');
  });

  it('a script runs with the rights of its access profile, and a required failure stops the chain', async () => {
    const { fgt, mails } = await lab();
    const script = (profile: string): string[] => ['set action-type cli-script', 'set script "config system global\nset admintimeout 42\nend"', `set accprofile "${profile}"`];
    await type(fgt, ['config system accprofile', 'edit "lecture"', 'set sysgrp read', 'next', 'end',
      ...stitch('ro', ['set event-type reboot'], [script('lecture')]), ...stitch('rw', ['set event-type reboot'], [script('super_admin')])]);
    expect(await type(fgt, ['diagnose automation test ro'])).toBe('automation test is done. stitch:ro');
    await settle();
    expect(await type(fgt, ['show system global'])).not.toContain('admintimeout 42');
    await type(fgt, ['diagnose automation test rw']);
    await settle();
    expect(await type(fgt, ['show system global'])).toContain('set admintimeout 42');
    await type(fgt, [...stitch('ferme', ['set event-type reboot'], [
      ['set action-type quarantine-forticlient'], MAIL], [['set required enable']]), 'diagnose automation test ferme']);
    await settle(10);
    expect(mails).toHaveLength(0);
  });

  it('a webhook posts the log to a web server over HTTP', async () => {
    const { fgt, server } = await lab();
    await type(server, ['sudo apt install -y nginx', 'sudo systemctl start nginx']);
    await type(fgt, stitch('badLogin', ['set event-type config-change'], [[
      'set action-type webhook', 'set uri "172.16.10.10/alerte"', 'set http-body "%%log%%"', 'set method post',
      'config http-headers', 'edit 1', 'set key "Header"', 'set value "1st Action"', 'next', 'end']]));
    await type(fgt, ['config system global', 'set admintimeout 20', 'end']);
    await settle(10);
    expect(await type(server, ['sudo tail -n 1 /var/log/nginx/access.log'])).toMatch(/^172\.16\.10\.1 .*"POST \/alerte HTTP\/1\.1"/);
  });

  it('the settings and the statistics of the automation daemon', async () => {
    const { fgt } = await lab();
    await type(fgt, [...stitch('Admin Fail', ['set event-type event-log', 'set logid 32002'], [MAIL], [['set delay 3', 'set required enable']]), 'diagnose automation test "Admin Fail"']);
    await settle(3_100);
    const settings = await type(fgt, ['diagnose test application autod 2']);
    expect(settings).toContain('stitch: Admin Fail\n\tdestinations: all\n\ttrigger: Admin Fail\n\tlocal hit: 1 relayed to: 0 relayed from: 0\n\tactions:\n'
      + '\t\tAdmin Fail-1 type:email interval:0\n\t\t\tdelay:3 required:yes\n\t\t\tsubject: Admin log in failed\n\t\t\tbody: %%log%%\n\t\t\tsender:\n\t\t\tmailto:admin@example.com;manager@example.com;');
    const statistics = await type(fgt, ['diagnose test application autod 3']);
    expect(statistics).toMatch(/stitch: Admin Fail\n\tlocal hit: 1 .*\n\tlast trigger:\w{3} \w{3} .*\n\tlast relay:\n\tactions:\n\t\tAdmin Fail-1:\n\t\t\tdone: 1 /);
    expect(statistics).toMatch(/\temail:\n\t\tflags:10\n\t\tstats: total:1 cur:0 done:1 drop:0/);
    expect(statistics).toContain('id:32002  local hit: 0 relayed to: 0 relayed from: 0\n\tAdmin Fail');
  });

  it('WITNESS: a disabled stitch does nothing', async () => {
    const { fgt, mails } = await lab();
    await type(fgt, [...stitch('muet', ['set event-type config-change'], [MAIL]),
      'config system automation-stitch', 'edit muet', 'set status disable', 'next', 'end']);
    mails.length = 0;
    await type(fgt, ['config system global', 'set admintimeout 20', 'end']);
    await settle(10);
    expect(mails).toHaveLength(0);
  });
});

describe('banned sources', () => {
  it('a ban blocks every packet of the source until it is lifted, with the documented list', async () => {
    const { fgt, pc } = await lab();
    const ping = 'ping -c 1 -W 1 172.16.10.10';
    expect(await type(pc, [ping])).toContain('1 received');
    await type(fgt, ['diagnose user banned-ip add src4 192.168.10.10 600 ips']);
    expect(await type(pc, [ping])).toContain('0 received');
    expect(await type(fgt, ['diagnose user banned-ip list'])).toMatch(
      /^src-ip-addr {7}created expires {18}cause\n192\.168\.10\.10 {5}\w{3} \w{3} [ \d]\d \d\d:\d\d:\d\d \d{4} \w{3} \w{3} [ \d]\d \d\d:\d\d:\d\d \d{4} IPS$/);
    clock.advance(601_000);
    expect(await type(pc, [ping])).toContain('1 received');
  });

  it('an IPS sensor with quarantine attacker bans the attacker', async () => {
    const { fgt, pc, server } = await lab();
    await type(server, ['sudo apt install -y nginx', 'sudo systemctl start nginx']);
    await type(fgt, [
      'config ips custom', 'edit "Traversal"',
      'set signature "F-SBID( --name \\"Traversal\\"; --protocol tcp; --service HTTP; --flow from_client; --pattern \\"etc/passwd\\"; --context uri; --severity high; )"',
      'set action block', 'next', 'end',
      'config ips sensor', 'edit "S"', 'config entries', 'edit 1', 'set severity high', 'set quarantine attacker', 'set quarantine-expiry 10m', 'next', 'end', 'next', 'end',
      'config firewall policy', 'edit 1', 'set utm-status enable', 'set ips-sensor S', 'next', 'end',
    ]);
    await type(pc, ['curl -s -m 2 "http://172.16.10.10/?f=../../etc/passwd"']);
    expect(await type(fgt, ['diagnose user banned-ip list'])).toMatch(/192\.168\.10\.10 .* IPS$/m);
    expect(await type(pc, ['ping -c 1 -W 1 172.16.10.10'])).toContain('0 received');
  });

  it('an antivirus profile quarantines the infected host', async () => {
    const { fgt, pc, server } = await lab();
    await type(server, ['sudo apt install -y nginx', 'sudo systemctl start nginx', `printf '%s' '${EICAR_SIGNATURE}' | sudo tee /var/www/html/x.txt >/dev/null`]);
    await type(fgt, [
      'config antivirus profile', 'edit "AV"', 'config http', 'set av-scan block', 'end', 'config nac-quar', 'set infected quar-src-ip', 'set expiry 1h', 'end', 'next', 'end',
      'config firewall policy', 'edit 1', 'set utm-status enable', 'set av-profile AV', 'next', 'end',
    ]);
    await type(pc, ['curl -s -m 2 http://172.16.10.10/x.txt']);
    expect(await type(fgt, ['diagnose user banned-ip list'])).toMatch(/192\.168\.10\.10 .* AV$/m);
  });

  it('ban-ip in a stitch bans the source of the log for good', async () => {
    const { fgt, pc } = await lab();
    await type(fgt, stitch('bannir', ['set event-type event-log', 'set logid 32002'], [['set action-type ban-ip']]));
    await type(pc, ['sshpass -p mauvais ssh -o StrictHostKeyChecking=no admin@192.168.10.1 "get system status"']);
    await settle(10);
    expect(await type(fgt, ['diagnose user banned-ip list'])).toMatch(/^192\.168\.10\.10 .* indefinite {15}Administrative$/m);
  });
});
