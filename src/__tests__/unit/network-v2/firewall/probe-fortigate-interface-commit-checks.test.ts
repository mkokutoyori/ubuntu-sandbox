/**
 * Commit checks measured on the real FortiOS 7.6.2 box (corpus ifaces): a VLAN interface needs its
 * parent, `redundant` is an interface type with members checked by interface-name, a DHCP server needs
 * a netmask and refuses an interface that is a DHCP client. Before the fix 5 of 6 cases fall; the
 * witness that passes either way is a complete VLAN interface committing.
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

describe('interface and DHCP commit checks', () => {
  it('a VLAN interface without parent is refused', async () => {
    const out = await lab('config system interface', 'edit v', 'set vdom root', 'set type vlan', 'set vlanid 11', 'next');
    expect(out[5]).toBe("Attribute 'interface' MUST be set.\nCommand fail. Return code 1");
  });
  it('a complete VLAN interface commits (witness)', async () => {
    const out = await lab('config system interface', 'edit v', 'set vdom root', 'set type vlan', 'set interface port1', 'set vlanid 11', 'next');
    expect(out[6]).toBe('');
  });
  it('redundant is an interface type', async () => {
    const out = await lab('config system interface', 'edit r', 'set type redundant');
    expect(out[2]).toBe('');
  });
  it('a redundant member must be an interface', async () => {
    const out = await lab('config system interface', 'edit r', 'set type redundant', 'set member nope');
    expect(out[3]).toContain('node_check_object fail! for interface-name nope');
  });
  it('a DHCP server without netmask is refused', async () => {
    const out = await lab('config system dhcp server', 'edit 50', 'set interface port1', 'next');
    expect(out[3]).toBe('Netmask cannot be 0.0.0.0.\nobject check operator error, -56, discard the setting\nCommand fail. Return code 1');
  });
  it('a DHCP server on a DHCP client interface is refused', async () => {
    const out = await lab('config system interface', 'edit port1', 'set mode dhcp', 'next', 'end',
      'config system dhcp server', 'edit 50', 'set interface port1', 'set netmask 255.255.255.0', 'next');
    expect(out[9]).toContain('Regular(Ethernet) DHCP servers cannot be created on interfaces that do not have a static IP address.');
  });
});
