/**
 * Measured on a fresh FortiOS 7.6.2 box (corpus misc 246-283): `config router ospf6` exists, with router-id (an IPv4
 * address), default-metric 1-16777214, auto-cost-ref-bandwidth 1-1000000, abr-type, spf-timers, bfd, the `area` table
 * keyed by an IPv4 id, the `ospf6-interface` table (interface datasource, cost 0-65535, priority 0-255) and the five
 * predefined `redistribute` entries. The simulator accepts and renders them; no OSPFv3 process is started from this
 * configuration (recorded in TODO.md). Before the fix 8 of the 9 cases fall; the WITNESS (the OSPFv2 branch exists) passes either way.
 */
import { describe, it, expect } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { setHintsEnabled } from '@/network/devices/firewall/vendors/fortios/FortiMessages';

async function lab(...lines: string[]): Promise<string[]> {
  setHintsEnabled(false);
  const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const out: string[] = [];
  for (const line of lines) out.push((await fw.executeCommand(line)).trim());
  return out;
}

const OSPF6 = ['config router ospf6'];

describe('router ospf6', () => {
  it('WITNESS: the OSPFv2 branch exists', async () => {
    expect((await lab('config router ospf', 'set router-id 1.1.1.1'))[1]).toBe('');
  });
  it('the branch is entered and takes a router-id', async () => {
    expect((await lab(...OSPF6, 'set router-id 1.1.1.1'))[1]).toBe('');
  });
  it('router-id refuses a non-address', async () => {
    const out = (await lab(...OSPF6, 'set router-id bogus'))[1];
    expect(out).toContain('Invalid ip address');
    expect(out).toContain('Return code -8');
  });
  it('default-metric and auto-cost-ref-bandwidth have their ranges', async () => {
    const out = await lab(...OSPF6, 'set default-metric 99999999', 'set auto-cost-ref-bandwidth 0');
    expect(out[1]).toContain('must be in the range of 1-16777214');
    expect(out[2]).toContain('must be in the range of 1-1000000');
  });
  it('spf-timers takes two numbers and refuses a word', async () => {
    const out = await lab(...OSPF6, 'set spf-timers 5 10', 'set spf-timers bogus');
    expect(out[1]).toBe('');
    expect(out[2]).toContain('user define attr spf-timers parse operator return unknown -651');
  });
  it('area is keyed by an IPv4 id', async () => {
    const out = await lab(...OSPF6, 'config area', 'edit 0.0.0.0', 'next', 'edit bogus');
    expect(out[3]).toBe('');
    expect(out[4]).toContain('node_check_object fail! for id bogus');
  });
  it('ospf6-interface checks interface, cost and priority', async () => {
    const out = await lab(...OSPF6, 'config ospf6-interface', 'edit "oi1"', 'set interface bogus', 'set cost 99999', 'set priority 999');
    expect(out[3]).toContain('entry not found in datasource');
    expect(out[4]).toContain('0-65535');
    expect(out[5]).toContain('0-255');
  });
  it('get lists the five redistribute entries', async () => {
    expect((await lab(...OSPF6, 'get'))[1]).toContain('== [ isis ]');
  });
  it('bfd refuses a word that is not enable or disable', async () => {
    expect((await lab(...OSPF6, 'set bfd maybe'))[1]).toContain("command parse error before 'maybe'");
  });
});
