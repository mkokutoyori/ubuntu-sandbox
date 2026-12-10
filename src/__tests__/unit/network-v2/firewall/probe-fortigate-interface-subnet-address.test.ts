/**
 * Measured on the real FortiOS 7.6.2 box (corpus ifaces): a VLAN interface takes role lan by default,
 * and an interface whose role is lan or dmz gets a firewall address `<name> address` of type
 * interface-subnet (network and mask of its IP, no subnet line without an IP) that keeps the interface
 * from being deleted ("The entry is used by other 1 entries", code -23) until the address is deleted.
 * Before the fix 5 of 7 cases fall; the two that pass either way are witnesses: a wan interface that gets no address, and deleting an address then an interface (nothing blocked it before).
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

const vlan = (name: string, id: number, ...extra: string[]) =>
  ['config system interface', `edit ${name}`, 'set vdom root', 'set type vlan', 'set interface port1', `set vlanid ${id}`, ...extra, 'next', 'end'];

describe('interface-subnet addresses', () => {
  it('a VLAN interface takes role lan', async () => {
    const out = await lab(...vlan('va', 20), 'show system interface va');
    expect(out[out.length - 1]).toContain('set role lan');
  });
  it('a lan interface gets an interface-subnet address with its network', async () => {
    const out = await lab(...vlan('vb', 21, 'set ip 10.21.0.5 255.255.255.0'), 'show firewall address');
    const text = out[out.length - 1];
    expect(text).toContain('edit "vb address"');
    expect(text).toContain('set type interface-subnet');
    expect(text).toContain('set subnet 10.21.0.0 255.255.255.0');
    expect(text).toContain('set interface "vb"');
  });
  it('without IP the address has no subnet line', async () => {
    const out = await lab(...vlan('va', 20), 'show firewall address');
    const block = out[out.length - 1].split('edit "va address"')[1] ?? '';
    expect(block).toContain('set type interface-subnet');
    expect(block.split('next')[0]).not.toContain('set subnet');
  });
  it('a wan interface gets none (witness)', async () => {
    const out = await lab(...vlan('vc', 22, 'set ip 10.22.0.1 255.255.255.0', 'set role wan'), 'show firewall address');
    expect(out[out.length - 1]).not.toContain('vc address');
  });
  it('the interface cannot be deleted while its address exists', async () => {
    const out = await lab(...vlan('vb', 21, 'set ip 10.21.0.5 255.255.255.0'), 'config system interface', 'delete vb');
    expect(out[out.length - 1]).toBe('The entry is used by other 1 entries\nCommand fail. Return code -23');
  });
  it('deleting the address frees the interface', async () => {
    const out = await lab(...vlan('vb', 21, 'set ip 10.21.0.5 255.255.255.0'), 'config firewall address', 'delete "vb address"', 'end',
      'config system interface', 'delete vb');
    expect(out[out.length - 1]).toBe('');
  });
  it('a policy can name the address', async () => {
    const out = await lab(...vlan('vb', 21, 'set ip 10.21.0.5 255.255.255.0'), 'config firewall policy', 'edit 1', 'set srcaddr "vb address"');
    expect(out[out.length - 1]).toBe('');
  });
});
