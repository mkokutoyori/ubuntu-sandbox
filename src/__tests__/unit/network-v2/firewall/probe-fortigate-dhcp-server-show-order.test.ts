/**
 * Measured on the real FortiOS 7.6.2 box (corpus ifaces 155 and `show full system dhcp server` of the shipped
 * fortilink server): the attributes of a dhcp server come in the order status, lease-time, dns-service, ntp-service,
 * domain, default-gateway, netmask, interface, then the child tables ip-range, options, reserved-address; a reserved
 * address does not print its default `action reserved`. Before the fix all 3 cases fall.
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

const SERVER = [
  'config system dhcp server', 'edit 50', 'set interface "port1"', 'set default-gateway 10.0.0.1', 'set netmask 255.255.255.0',
  'set lease-time 0', 'set dns-service default', 'set domain "example.com"', 'set ntp-service local',
  'config reserved-address', 'edit 1', 'set action reserved', 'set ip 10.0.0.11', 'set mac 00:11:22:33:44:55', 'next', 'end',
  'config ip-range', 'edit 2', 'set start-ip 10.0.0.10', 'set end-ip 10.0.0.20', 'next', 'end',
];

describe('dhcp server show order', () => {
  it('attributes come in the real order', async () => {
    const out = (await lab(...SERVER, 'show'))[SERVER.length];
    const at = (text: string) => out.indexOf(text);
    expect(at('set lease-time')).toBeLessThan(at('set dns-service'));
    expect(at('set domain')).toBeLessThan(at('set default-gateway'));
    expect(at('set netmask')).toBeLessThan(at('set interface'));
  });
  it('child tables follow the interface, ip-range first', async () => {
    const out = (await lab(...SERVER, 'show'))[SERVER.length];
    expect(out.indexOf('set interface')).toBeLessThan(out.indexOf('config ip-range'));
    expect(out.indexOf('config ip-range')).toBeLessThan(out.indexOf('config reserved-address'));
  });
  it('a reserved address hides its default action', async () => {
    const out = (await lab(...SERVER, 'show'))[SERVER.length];
    expect(out).not.toContain('set action reserved');
  });
});
