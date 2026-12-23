/*
 * Probe: what a real FortiOS 7.6.2 build 3462 prints when the configuration of the FortiGate book is typed into it.
 * `show` printed any value typed, even at its default; the policy attributes came in the order of the schema; `next` said nothing; two policies could share
 * a name, and a policy could name an interface held by a zone or by the SD-WAN; factory schedules, zone, health checks and OSPF redistribution blocks
 * were missing. Every text is the captured one (`fortios-7.6.2-book-capture.json` holds the whole replay).
 * Discriminated on the previous commit: 11 of 13 fall. The 2 others are the witnesses.
 */
import { describe, it, expect } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';

async function type(fgt: FortiGate, commands: readonly string[]): Promise<string[]> {
  const out: string[] = [];
  for (const command of commands) out.push(await fgt.executeCommand(command));
  return out;
}

const box = () => new FortiGate('firewall-fortinet', 'FGT', 0, 0);
const last = (replies: readonly string[]) => replies[replies.length - 1].trim();
const POLICY = (...extra: string[]) => ['config firewall policy', 'edit 1', 'set name "LAN"', 'set srcintf "port1"', 'set dstintf "port2"', 'set srcaddr "all"',
  'set dstaddr "all"', 'set action accept', 'set schedule "always"', 'set service "ALL"', ...extra, 'next'];

describe('show', () => {
  it('leaves out a value typed at its default', async () => {
    const fgt = box();
    await type(fgt, ['config router static', 'edit 1', 'set dst 0.0.0.0 0.0.0.0', 'set gateway 192.0.2.1', 'set device "port1"', 'set distance 10', 'next', 'end']);
    expect(await fgt.executeCommand('show router static')).toBe('config router static\n    edit 1\n        set gateway 192.0.2.1\n        set device "port1"\n    next\nend');
  });

  it('witness: a value typed away from its default stays', async () => {
    const fgt = box();
    await type(fgt, ['config router static', 'edit 1', 'set dst 10.0.0.0 255.0.0.0', 'set gateway 192.0.2.1', 'set device "port1"', 'set distance 20', 'next', 'end']);
    expect(await fgt.executeCommand('show router static')).toContain('set distance 20');
  });

  it('writes the attributes of a policy in the order of the real box', async () => {
    const fgt = box();
    await type(fgt, [...POLICY('set utm-status enable', 'set nat enable', 'set logtraffic all', 'set webfilter-profile "default"', 'set ssl-ssh-profile "certificate-inspection"'), 'end']);
    const names = [...(await fgt.executeCommand('show firewall policy 1')).matchAll(/^ {8}set (\S+)/gm)].map(match => match[1]);
    expect(names).toEqual(['name', 'uuid', 'srcintf', 'dstintf', 'action', 'srcaddr', 'dstaddr', 'schedule', 'service', 'utm-status',
      'ssl-ssh-profile', 'webfilter-profile', 'logtraffic', 'nat']);
  });

  it('lists the three schedules of a factory box', async () => {
    const shown = await box().executeCommand('show firewall schedule recurring');
    expect([...shown.matchAll(/edit "([^"]+)"/g)].map(match => match[1])).toEqual(['always', 'none', 'default-darrp-optimize']);
    expect(shown).toMatch(/set start 01:00\n +set end 01:30\n +set day sunday/);
  });

  it('prints the factory zone and health checks of an SD-WAN', async () => {
    const shown = await box().executeCommand('show system sdwan');
    expect(shown).toMatch(/config zone\n +edit "virtual-wan-link"\n +next/);
    expect([...shown.matchAll(/edit "(Default_[^"]+)"/g)].map(match => match[1])).toEqual(
      ['Default_DNS', 'Default_Office_365', 'Default_Gmail', 'Default_Google Search', 'Default_FortiGuard']);
  });

  it('prints the redistribution blocks of an OSPF process after its passive interfaces', async () => {
    const fgt = box();
    await type(fgt, ['config router ospf', 'set router-id 1.1.1.1', 'config area', 'edit 0.0.0.0', 'next', 'end', 'config network', 'edit 1', 'set prefix 10.0.0.0 255.0.0.0', 'next', 'end', 'set passive-interface "port1"', 'end']);
    expect(await fgt.executeCommand('show router ospf')).toMatch(/config area[\s\S]*config network[\s\S]*set passive-interface "port1"\n {4}config redistribute "connected"\n {4}end/);
  });
});

describe('what the box says when an entry is saved', () => {
  it.each([
    ['static', '0.0.0.0/0'], ['static6', '::/0'],
  ])('a %s route to everything', async (table, destination) => {
    expect(last(await type(box(), [`config router ${table}`, 'edit 1', 'set device "port1"', 'next'])))
      .toBe(`The destination is set to ${destination} which means all IP addresses.`);
  });

  it('witness: a route to one network says nothing, nor does an edit of the distance', async () => {
    const replies = await type(box(), ['config router static', 'edit 1', 'set dst 10.0.0.0/8', 'set device "port1"', 'next',
      'edit 2', 'set device "port1"', 'next', 'edit 2', 'set distance 20', 'next']);
    expect([replies[4], replies[10]]).toEqual(['', '']);
  });

  it('a policy with a profile and no SSL inspection', async () => {
    expect(last(await type(box(), POLICY('set utm-status enable', 'set av-profile "default"'))))
      .toBe("This policy has the following warnings:\nThe non-inspection profile doesn't perform SSL inspection.");
    expect(last(await type(box(), POLICY('set utm-status enable')))).toBe('');
    expect(last(await type(box(), POLICY('set utm-status enable', 'set av-profile "default"', 'set ssl-ssh-profile "certificate-inspection"')))).toBe('');
  });
});

describe('what a policy refuses', () => {
  it('the name of another policy, not its own', async () => {
    const replies = await type(box(), [...POLICY(), 'edit 1', 'set name "LAN"', 'next', 'edit 2', 'set name "LAN"']);
    expect(replies[13]).toBe('');
    expect(last(replies).replace(/\n+/g, '\n')).toBe("'LAN' is already used by firewall.policy '1'\nnode_check_object fail! for name LAN\nvalue parse error before 'LAN'\nCommand fail. Return code -651");
  });

  it.each([
    ['a zone', ['config system zone', 'edit "Z"', 'set interface "port3"', 'next', 'end']],
    ['the SD-WAN', ['config system sdwan', 'set status enable', 'config members', 'edit 1', 'set interface "port3"', 'next', 'end', 'end']],
  ])('an interface held by %s', async (_label, holder) => {
    expect(last(await type(box(), [...holder, 'config firewall policy', 'edit 1', 'set srcintf "port3"']))).toContain('node_check_object fail! for name port3');
  });
});
