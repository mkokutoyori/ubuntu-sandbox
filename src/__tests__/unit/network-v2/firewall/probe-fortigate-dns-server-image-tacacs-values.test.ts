/**
 * Measured on the real FortiOS 7.6.2 box (corpus app 206, 207, 287, 406, 430, 433): replacemsg-image refuses invalid
 * base64 (-50) and an entry without data (`Error: No image data!`); tacacs+ `source-ip` must belong to an interface;
 * dns-database `forwarder` refuses a bad address (`The IP address is not assignable.`); dns-server has
 * `dnsfilter-profile` (a datasource reference), `doh`, `doh3` and `doq`. Before the fix 7 of the 8 cases fall; the
 * WITNESS (valid base64 is accepted) passes either way.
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

describe('dns-server, replacemsg-image, tacacs+ and dns-database values', () => {
  it('WITNESS: valid base64 is accepted', async () => {
    expect((await lab('config system replacemsg-image', 'edit "i1"', 'set image-base64 "YWJj"'))[2]).toBe('');
  });
  it('invalid base64 is refused', async () => {
    const out = (await lab('config system replacemsg-image', 'edit "i1"', 'set image-base64 "abc"'))[2];
    expect(out).toContain('Invalid Base64 data (data length not a multiple of 4).');
    expect(out).toContain('Return code -50');
  });
  it('an image without data is not kept', async () => {
    const out = (await lab('config system replacemsg-image', 'edit "i1"', 'next'))[2];
    expect(out).toContain('Error: No image data!');
  });
  it('tacacs+ source-ip must belong to an interface', async () => {
    const out = (await lab('config user tacacs+', 'edit "t1"', 'set source-ip 10.9.9.9'))[2];
    expect(out).toContain('10.9.9.9 does not match any interface ip in vdom root.');
  });
  it('dns-database forwarder refuses a bad address', async () => {
    const out = (await lab('config system dns-database', 'edit "z1"', 'set forwarder 999.0.0.1'))[2];
    expect(out).toContain('The IP address is not assignable.');
  });
  it('dns-server prints its three transport switches', async () => {
    const out = (await lab('config system dns-server', 'edit "port1"', 'show full'))[2];
    expect(out).toContain('set doh disable');
    expect(out).toContain('set doh3 disable');
    expect(out).toContain('set doq disable');
  });
  it('dns-server prints the empty dnsfilter-profile', async () => {
    expect((await lab('config system dns-server', 'edit "port1"', 'show full'))[2]).toContain("set dnsfilter-profile ''");
  });
  it('dns-server dnsfilter-profile is a datasource reference', async () => {
    expect((await lab('config system dns-server', 'edit "port1"', 'set dnsfilter-profile bogus'))[2]).toContain('entry not found in datasource');
  });
});
