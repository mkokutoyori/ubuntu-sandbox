/**
 * Measured on the real FortiOS 7.6.2 box (corpora utm3 15/21, nat6 145, sysmisc): `show full` typed inside an entry of
 * a child table prints `config <table>` with that entry (the simulator printed nothing); a dlp dictionary entry has no
 * `repeat` while its dictionary has `match-around enable` (a child reads its parent); a vip6 real server shows
 * `set port` but not `set status active`, the default. Before the fix 4 of the 6 cases fall (the non-default status one too: `show` inside
 * the entry printed nothing); the two that pass either way are WITNESSES (repeat is accepted while match-around is off,
 * and again after it is disabled).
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

const DICTIONARY = ['config dlp dictionary', 'edit "d1"'];

describe('nested entry views and parent gating', () => {
  it('show full inside an entry of a child table prints the entry', async () => {
    const out = await lab(...DICTIONARY, 'config entries', 'edit 1', 'show full');
    expect(out[4]).toContain('config entries');
    expect(out[4]).toContain('edit 1');
    expect(out[4]).toContain("set type ''");
  });
  it('WITNESS: repeat is accepted while match-around is off', async () => {
    const out = await lab(...DICTIONARY, 'config entries', 'edit 1', 'set repeat enable');
    expect(out[4]).toBe('');
  });
  it('repeat is refused while the dictionary has match-around enabled', async () => {
    const out = await lab(...DICTIONARY, 'set match-around enable', 'config entries', 'edit 1', 'set repeat enable');
    expect(out[5]).toContain("command parse error before 'repeat'");
  });
  it('repeat comes back when match-around is disabled again', async () => {
    const out = await lab(...DICTIONARY, 'set match-around enable', 'set match-around disable', 'config entries', 'edit 1', 'set repeat enable');
    expect(out[6]).toBe('');
  });
  it('a vip6 real server does not show the default status', async () => {
    const out = await lab('config firewall vip6', 'edit "v1"', 'set type server-load-balance', 'config realservers', 'edit 1',
      'set ip 2001:db8::5', 'set port 80', 'set status active', 'show');
    expect(out[8]).toContain('set port 80');
    expect(out[8]).not.toContain('set status');
  });
  it('WITNESS: a non-default status is shown', async () => {
    const out = await lab('config firewall vip6', 'edit "v1"', 'set type server-load-balance', 'config realservers', 'edit 1',
      'set ip 2001:db8::5', 'set status standby', 'show');
    expect(out[7]).toContain('set status standby');
  });
});
