/**
 * Measured on the real FortiOS 7.6.2 box (corpus mgmt): `system sflow` is a collectors table without
 * global attributes, `system speed-test-server` is an internally maintained table, ipip-tunnel gateway
 * wording, wccp address checks, auto-script needs a script, and setting the key attribute of any table
 * is a parse error. Before the fix all 8 cases fall (no witness in this probe: each case needs the new table or
 * wording, the multicast case also asserts the valid address is accepted).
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

describe('management tables', () => {
  it('system sflow has no global attribute', async () => {
    const out = await lab('config system sflow', 'set collector-ip 10.9.9.9');
    expect(out[1]).toContain("command parse error before 'collector-ip'");
  });
  it('sflow collectors live in a child table and get lists it once', async () => {
    const out = await lab('config system sflow', 'config collectors', 'edit 1', 'set collector-ip 10.1.1.1', 'next', 'end', 'get');
    expect(out[6]).toBe('collectors:\n    == [ 1 ]\n    id:     1');
  });
  it('speed-test-server entries are not editable', async () => {
    const out = await lab('config system speed-test-server', 'edit st1');
    expect(out[1]).toBe("This table is internally maintained, not editable by user\nnode_check_object fail! for name st1\n\nvalue parse error before 'st1'\nCommand fail. Return code -61");
  });
  it('ipip-tunnel refuses a bad gateway with the box wording', async () => {
    const out = await lab('config system ipip-tunnel', 'edit t', 'set remote-gw 999.1.1.1', 'set local-gw abc');
    expect(out[2]).toContain('invalid gateway address!');
    expect(out[3]).toContain('invalid gateway address!');
  });
  it('wccp group-address must be multicast', async () => {
    const out = await lab('config system wccp', 'edit 1', 'set group-address 10.0.0.1', 'set group-address 224.0.0.1');
    expect(out[2]).toContain('ip address must be a multicast (Class D) ip');
    expect(out[3]).toBe('');
  });
  it('wccp router-id must be an address', async () => {
    const out = await lab('config system wccp', 'edit 1', 'set router-id bogus');
    expect(out[2]).toContain('invalid ip address');
  });
  it('auto-script needs a script', async () => {
    const out = await lab('config system auto-script', 'edit s', 'next');
    expect(out[2]).toContain('Script can not be empty.');
  });
  it('the key attribute of a table cannot be set', async () => {
    const out = await lab('config firewall address', 'edit a', 'set name x');
    expect(out[2]).toBe("command parse error before 'name'\nCommand fail. Return code -61");
  });
});
