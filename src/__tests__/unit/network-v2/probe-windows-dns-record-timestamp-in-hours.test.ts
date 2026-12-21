/*
 * Windows DNS Server: a record's time stamp is kept in whole hours.
 *
 * Authority: MS-DNSP 2.2.2.2.5 DNS_RPC_RECORD, "dwTimeStamp: The time stamp,
 * in hours, for the record when it received the last update", and 3.1.1.2.1,
 * "NoRefreshInterval: The No Refresh interval value, in hours, for the zone"
 * (learn.microsoft.com/openspecs, read for this change). Samba, which serves
 * the same protocol to Windows tools, computes the value by an integer
 * division (source4/dns_server/dnsserver_common.c, unix_to_dns_timestamp:
 * nt /= NTTIME_TO_HOURS), so the hour is truncated, never rounded up.
 *
 * Measured before the change: a record registered at 00:37:12 by a dynamic
 * update showed Timestamp 12:37:12 AM, minutes and seconds included, and so
 * did a record stamped by -AgeRecord or by Set-DnsServerResourceRecordAging.
 *
 * Discrimination (git stash of src/network): 3 of the 5 cases fall before the
 * change. The two that pass either way: the WITNESS (the dynamic update is
 * accepted and the record carries a time stamp at all, which proves the lab
 * and its clock are sound) and the static record without -AgeRecord, whose
 * Timestamp stays empty (non-regression).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { IPAddress, SubnetMask, resetCounters } from '@/network/core/types';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

const SERVER = '10.0.0.1';
const PAST_THE_HOUR_MS = 37 * 60_000 + 12_000;
const HOUR_MS = 3_600_000;

beforeEach(() => { resetCounters(); resetDeviceCounters(); Logger.clear(); });

const run = async (d: WindowsServer, line: string) => (await PowerShellSubShell.create(d).subShell.processLine(line)).output.join('\n');

async function lab(): Promise<{ wns: WindowsServer; pc: LinuxPC }> {
  const sw = new GenericSwitch('switch-generic', 'sw', 8, 0, 0);
  const wns = new WindowsServer('WNS1');
  const pc = new LinuxPC('linux-pc', 'PC1');
  const mask = new SubnetMask('255.255.255.0');
  [wns, pc].forEach((d, i) => new Cable(`c${i}`).connect(d.getPorts()[0], sw.getPorts()[i]));
  wns.getPorts()[0].configureIP(new IPAddress(SERVER), mask);
  pc.getPorts()[0].configureIP(new IPAddress('10.0.0.100'), mask);
  wns.setCurrentUser('Administrator');
  await run(wns, 'Install-WindowsFeature DNS');
  await run(wns, 'Add-DnsServerPrimaryZone -Name lab.test');
  await run(wns, 'Set-DnsServerPrimaryZone -Name lab.test -DynamicUpdate NonsecureAndSecure');
  const minute = Number(await run(wns, '(Get-Date).Minute'));
  const second = Number(await run(wns, '(Get-Date).Second'));
  wns.advanceTime((PAST_THE_HOUR_MS - (minute * 60_000 + second * 1000) + HOUR_MS) % HOUR_MS);
  return { wns, pc };
}

const register = (pc: LinuxPC, name: string) =>
  pc.executeCommand(`printf 'server ${SERVER}\\nzone lab.test\\nupdate add ${name}.lab.test 300 A 10.0.0.9\\nsend\\n' | nsupdate`);

const stamp = (wns: WindowsServer, name: string, field: string) =>
  run(wns, `(Get-DnsServerResourceRecord -ZoneName lab.test -Name ${name}).Timestamp.${field}`);

describe('a record time stamp is a whole hour (MS-DNSP dwTimeStamp)', () => {
  it('WITNESS: the dynamic update is accepted and the record is time-stamped, at 37 minutes past the hour', async () => {
    const { wns, pc } = await lab();
    expect(await register(pc, 'dyn')).toBe('');
    expect(await run(wns, '(Get-Date).Minute')).toBe('37');
    expect(await stamp(wns, 'dyn', 'Year')).toMatch(/^\d{4}$/);
  });

  it('a record registered by a dynamic update at hh:37:12 is stamped hh:00:00', async () => {
    const { wns, pc } = await lab();
    await register(pc, 'dyn');
    expect(await stamp(wns, 'dyn', 'Minute')).toBe('0');
    expect(await stamp(wns, 'dyn', 'Second')).toBe('0');
    expect(await stamp(wns, 'dyn', 'Hour')).toBe(await run(wns, '(Get-Date).Hour'));
  });

  it('-AgeRecord stamps a static record with the hour as well', async () => {
    const { wns } = await lab();
    await run(wns, 'Add-DnsServerResourceRecordA -ZoneName lab.test -Name aged -IPv4Address 10.0.0.7 -AgeRecord');
    expect(await stamp(wns, 'aged', 'Minute')).toBe('0');
    expect(await stamp(wns, 'aged', 'Second')).toBe('0');
  });

  it('Set-DnsServerResourceRecordAging stamps with the hour as well', async () => {
    const { wns } = await lab();
    await run(wns, 'Set-DnsServerZoneAging -Name lab.test -Aging $true');
    await run(wns, 'Add-DnsServerResourceRecordA -ZoneName lab.test -Name later -IPv4Address 10.0.0.8');
    await run(wns, 'Set-DnsServerResourceRecordAging -ZoneName lab.test -NodeName later -Force');
    expect(await stamp(wns, 'later', 'Minute')).toBe('0');
    expect(await stamp(wns, 'later', 'Second')).toBe('0');
  });

  it('a static record added without -AgeRecord carries no time stamp', async () => {
    const { wns } = await lab();
    await run(wns, 'Add-DnsServerResourceRecordA -ZoneName lab.test -Name www -IPv4Address 10.0.0.5');
    expect(await run(wns, '(Get-DnsServerResourceRecord -ZoneName lab.test -Name www).Timestamp')).toBe('');
  });
});
