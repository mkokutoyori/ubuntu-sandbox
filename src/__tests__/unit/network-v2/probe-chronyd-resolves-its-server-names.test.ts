/**
 * Probe — chronyd resolves the names of its sources, a clock that follows NTP signs its log lines without
 * a leading character, and a first NTP sample is not aged from 1970.
 *
 * Authority: chrony 4.5 ntp_sources.c (NSR_AddSourceByName, name_resolve_handler: `Invalid host %s` on a
 * permanent failure, retry after 7 * 2^n seconds with n from 2 to 9 on a temporary one, a pool holds
 * MIN(2 * maxsources, 16) unresolved records), nameserv.c (EAI_AGAIN is DNS_TryAgain), sources.c
 * (log_selection_source: `Selected source ADDRESS (NAME)`), client.c (-N prints the name of the source).
 * glibc 2.35 resolv: without a nameserver line the query goes to 127.0.0.1 and ends in EAI_AGAIN.
 * Cisco: the captures of ntc-templates (cisco_ios/show_logging) and of official_docs/cisco print
 * `Jan 30 14:11:11.354: %...` with an authoritative clock and `*Sep 14 ...` without; pmciscoios.c skips
 * only `*` and `.`, so a blank made rsyslog refuse the line. RFC 5905 section 10: the dispersion of a
 * filter stage is at most MAXDISP, 16 seconds.
 *
 * util-linux v2.37.2 misc-utils/logger.c: ntp_gettime() TIME_OK writes isSynced="1" and syncAccuracy, the maxerror
 * of the kernel; chrony sys_timex.c clears STA_UNSYNC only with rtcsync; Linux grows maxerror by 500 us a second.
 *
 * Measured before the fix: `server srv iburst` stayed `1 sources with unknown address` for ever, the pool
 * counted for one, a synchronised switch sent `<189>37: SW:  Dec 23 ...`, Windows announced a root
 * dispersion of 6645 seconds, and logger wrote isSynced="0" where timedatectl answered yes.
 *
 * Discriminated against the parent tree: 8 of the 9 cases fall. The witness (a source given by its
 * address is selected and printed without a name) passes either way: it proves the lab is sound.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { Cable } from '@/network/hardware/Cable';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import type { VirtualTimeScheduler } from '@/events/Scheduler';
import { installVirtualClock } from '../../support/ntpTime';

let clock: VirtualTimeScheduler;

beforeEach(() => {
  clock = installVirtualClock();
  clock.setEpochOrigin(Date.UTC(2026, 11, 23, 9, 0, 0));
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
});

async function elapse(seconds: number): Promise<void> {
  for (let second = 0; second < seconds; second++) {
    clock.advance(1000);
    await new Promise((resolve) => setImmediate(resolve));
  }
}

const CONF = '/etc/chrony/chrony.conf';

async function lab() {
  const sw = new CiscoSwitch('switch-cisco', 'SW');
  const server = new LinuxServer('linux-server', 'srv');
  const client = new LinuxServer('linux-server', 'cli');
  const win = new WindowsPC('windows-pc', 'WIN');
  win.setCurrentUser('Administrator');
  new Cable('a').connect(server.getPort('eth0')!, sw.getPorts()[0]);
  new Cable('b').connect(client.getPort('eth0')!, sw.getPorts()[1]);
  new Cable('c').connect(win.getPorts()[0], sw.getPorts()[2]);
  await server.executeCommand('ip addr add 10.0.0.1/24 dev eth0 && ip link set eth0 up');
  await client.executeCommand('ip addr add 10.0.0.2/24 dev eth0 && ip link set eth0 up');
  await win.executeCommand('netsh interface ip set address "Ethernet0" static 10.0.0.3 255.255.255.0');
  for (const line of ['enable', 'configure terminal', 'spanning-tree portfast default', 'interface Vlan1',
    'ip address 10.0.0.4 255.255.255.0', 'no shutdown', 'end']) await sw.executeCommand(line);
  await server.executeCommand(`printf 'local stratum 8\\nallow 10.0.0.0/24\\n' > ${CONF}`);
  await server.executeCommand('systemctl restart chrony');
  await elapse(60);
  return { sw, server, client, win };
}

async function follow(client: LinuxServer, line: string): Promise<void> {
  await client.executeCommand(`printf '${line}\\n' > ${CONF}`);
  await client.executeCommand('systemctl restart chrony');
}

describe('chronyd resolves the names of its sources', () => {
  it('witness: a source given by its address is selected', async () => {
    const { client } = await lab();
    await follow(client, 'server 10.0.0.1 iburst');
    await elapse(15);
    expect(await client.executeCommand('chronyc sources')).toMatch(/\^\* 10\.0\.0\.1 +8 /);
    expect(await client.executeCommand('grep Selected /var/log/syslog')).toMatch(/Selected source 10\.0\.0\.1$/m);
  });

  it('a name of /etc/hosts becomes an address, and the log names both', async () => {
    const { client } = await lab();
    await client.executeCommand("echo '10.0.0.1 clock.lan' >> /etc/hosts");
    await follow(client, 'server clock.lan iburst');
    await elapse(15);
    expect(await client.executeCommand('chronyc activity')).toContain('1 sources online');
    expect(await client.executeCommand('grep Selected /var/log/syslog')).toContain('Selected source 10.0.0.1 (clock.lan)');
  });

  it('chronyc -N and sourcename give the name back', async () => {
    const { client } = await lab();
    await client.executeCommand("echo '10.0.0.1 clock.lan' >> /etc/hosts");
    await follow(client, 'server clock.lan iburst');
    await elapse(15);
    expect(await client.executeCommand('chronyc -N sources')).toMatch(/\^\* clock\.lan +8 /);
    expect(await client.executeCommand('chronyc -n sources')).toMatch(/\^\* 10\.0\.0\.1 +8 /);
    expect((await client.executeCommand('chronyc sourcename 10.0.0.1')).trim()).toBe('clock.lan');
  });

  it('without a name server the lookup is retried 28 seconds later', async () => {
    const { client } = await lab();
    await follow(client, 'server clock.lan iburst');
    await elapse(20);
    expect(await client.executeCommand('chronyc activity')).toContain('1 sources with unknown address');
    expect(await client.executeCommand('grep -c "Invalid host clock.lan" /var/log/syslog')).toContain('0');
    await client.executeCommand("echo '10.0.0.1 clock.lan' >> /etc/hosts");
    expect(await client.executeCommand('chronyc activity')).toContain('0 sources online');
    await elapse(20);
    expect(await client.executeCommand('chronyc activity')).toContain('1 sources online');
  });

  it('a pool waits for twice its four sources', async () => {
    const { client } = await lab();
    await follow(client, 'pool clock.lan iburst');
    await elapse(2);
    expect(await client.executeCommand('chronyc activity')).toContain('8 sources with unknown address');
  });

  it('chronyc add server takes a name', async () => {
    const { client } = await lab();
    await client.executeCommand("echo '10.0.0.1 clock.lan' >> /etc/hosts");
    await follow(client, 'makestep 1 3');
    expect(await client.executeCommand('chronyc add server clock.lan iburst')).toContain('200 OK');
    await elapse(15);
    expect(await client.executeCommand('chronyc -N sources')).toMatch(/\^\* clock\.lan +8 /);
  });

  it('timedatectl and logger agree on the synchronised clock, which rtcsync alone allows', async () => {
    const { client } = await lab();
    await follow(client, 'server 10.0.0.1 iburst');
    await elapse(15);
    expect(await client.executeCommand('timedatectl')).toContain('System clock synchronized: no');
    expect(await client.executeCommand('logger --rfc5424 -s hello 2>&1')).toContain('isSynced="0"]');
    await follow(client, 'server 10.0.0.1 iburst\\nrtcsync');
    await elapse(15);
    expect(await client.executeCommand('timedatectl')).toContain('System clock synchronized: yes');
    expect(await client.executeCommand('logger --rfc5424 -s hello 2>&1')).toMatch(/isSynced="1" syncAccuracy="\d+"\]/);
  });
});

describe('the other clocks of the lab', () => {
  it('a synchronised switch starts its line with the month', async () => {
    const { sw } = await lab();
    for (const line of ['configure terminal', 'service timestamps log datetime msec', 'ntp server 10.0.0.1', 'end']) await sw.executeCommand(line);
    await elapse(500);
    for (const line of ['configure terminal', 'end']) await sw.executeCommand(line);
    const lines = (await sw.executeCommand('show logging')).split('\n').filter((line) => line.includes('CONFIG_I'));
    expect(lines[0]).toMatch(/^\*[A-Z][a-z]{2} /);
    expect(lines[lines.length - 1]).toMatch(/^[A-Z][a-z]{2} /);
  });

  it('Windows announces less than 16 seconds of dispersion', async () => {
    const { win } = await lab();
    await win.executeCommand('net stop w32time');
    await win.executeCommand('w32tm /config /syncfromflags:manual /manualpeerlist:"10.0.0.1" /update');
    await win.executeCommand('net start w32time');
    await elapse(5);
    const text = await win.executeCommand('w32tm /query /status');
    expect(text).toContain('Stratum: 9');
    expect(Number(/Root Dispersion: ([\d.]+)s/.exec(text)![1])).toBeLessThan(16);
  });
});
