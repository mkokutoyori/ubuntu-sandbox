/**
 * Measured on the real FortiOS 7.6.2 box (corpus vpn2): with `external enable` a waf profile has no inspection
 * sub-table (`config signature`, `config constraint` are parse errors; a child spec's availability now gates
 * `config <child>`), and a wanopt peer refuses a broadcast or invalid address with `Peer IP cannot be broadcast
 * address.` (-8). Before the fix 2 of the 4 cases fall (the peer and the external-enable case; the re-enable case passes either way); the plain `config signature` of a profile without
 * external is the witness.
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

describe('waf external and wanopt peer', () => {
  it('WITNESS: a profile without external has its signature table', async () => {
    expect((await lab('config waf profile', 'edit "w1"', 'config signature'))[2]).toBe('');
  });
  it('external enable removes the inspection sub-tables', async () => {
    const out = await lab('config waf profile', 'edit "w1"', 'set external enable', 'config signature', 'config constraint');
    expect(out[3]).toContain("command parse error before 'signature'");
    expect(out[4]).toContain("command parse error before 'constraint'");
  });
  it('external disable gives them back', async () => {
    const out = await lab('config waf profile', 'edit "w1"', 'set external enable', 'set external disable', 'config signature');
    expect(out[4]).toBe('');
  });
  it('a wanopt peer refuses a broadcast address', async () => {
    const out = await lab('config wanopt peer', 'edit "p1"', 'set ip 255.255.255.255');
    expect(out[2]).toContain('Peer IP cannot be broadcast address.');
  });
});
