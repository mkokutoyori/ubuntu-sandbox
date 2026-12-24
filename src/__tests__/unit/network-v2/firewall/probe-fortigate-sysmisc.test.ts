/**
 * Measured on the real FortiOS 7.6.2 box (corpus sysmisc): `unset` of an attribute the object hides is a
 * parse error like `set`, autoupdate schedule has `time` (hh:mm, hour <= 23, minute <= 60) and a weekly-only
 * `day`, session-ttl refuses a value out of range with its own message, NTP authentication and its key
 * attributes exist only when server mode (and authentication) is on, `get` masks a secret with `*`, and
 * password-policy carries login-lockout-upon-downgrade. Before the fix 7 of the 9 cases fall; the
 * session-ttl in-range case is the witness that the lab accepts what the box accepts, and the unset case passes either way for the attribute it names (expire-day was already gated by expire-status; the corpus line 169 covers the status-disabled chain).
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

describe('system misc families', () => {
  it('WITNESS: session-ttl accepts an in-range default', async () => {
    expect((await lab('config system session-ttl', 'set default 3600'))[1]).toBe('');
  });
  it('unset of a hidden attribute is a parse error', async () => {
    const out = await lab('config system password-policy', 'unset expire-day');
    expect(out[1]).toContain("command parse error before 'expire-day'");
  });
  it('autoupdate schedule takes a time and rejects hour 25', async () => {
    const out = await lab('config system autoupdate schedule', 'set frequency daily', 'set time 02:60', 'set time 25:00');
    expect(out[2]).toBe('');
    expect(out[3]).toContain('node_check_object fail! for time 25:00');
  });
  it('day only exists for the weekly frequency', async () => {
    const out = await lab('config system autoupdate schedule', 'set frequency daily', 'set day Monday', 'set frequency weekly', 'set day Monday', 'set day Funday');
    expect(out[2]).toContain("command parse error before 'day'");
    expect(out[4]).toBe('');
    expect(out[5]).toContain("command parse error before 'Funday'");
  });
  it('session-ttl names its range', async () => {
    const out = await lab('config system session-ttl', 'set default 0');
    expect(out[1]).toContain('The value must be between 300 and 2764800');
    expect(out[1]).toContain('node_check_object fail! for default 0');
  });
  it('session-ttl port timeout names its own range', async () => {
    const out = await lab('config system session-ttl', 'config port', 'edit 80', 'set timeout abc');
    expect(out[3]).toContain('The value must be between 1 and 2764800');
  });
  it('NTP authentication needs server mode', async () => {
    const out = await lab('config system ntp', 'set server-mode disable', 'set authentication enable', 'set server-mode enable', 'set authentication enable', 'set key-id 5');
    expect(out[2]).toContain("command parse error before 'authentication'");
    expect(out[4]).toBe('');
    expect(out[5]).toBe('');
  });
  it('get masks the tunneling password', async () => {
    const out = await lab('config system autoupdate tunneling', 'set password p1', 'get');
    expect(out[2]).toContain('password            : *');
  });
  it('password-policy has login-lockout-upon-downgrade', async () => {
    const out = await lab('config system password-policy', 'show full');
    expect(out[1]).toContain('set login-lockout-upon-downgrade disable');
  });
});
