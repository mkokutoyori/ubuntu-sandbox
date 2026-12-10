/**
 * Measured on a fresh FortiOS 7.6.2 box (corpus misc 203, 214-222, 310-311): system fortisandbox
 * refuses a malformed `email`; system mobile-tunnel is typed (roaming-interface is a datasource, home-agent refuses a
 * bad address with `invalid home agent address!`, lifetime 180-65535, renew-interval 5-60, reg-interval 5-300,
 * reg-retry 1-30); system vdom-link `type` is `ppp` (default) or `ethernet`. Before the fix 5 of the 8 cases fall; the
 * other three pass either way (the WITNESSES, a valid email and a valid lifetime, and the refusal of a bad vdom-link type).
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

const TUNNEL = ['config system mobile-tunnel', 'edit "mt1"'];

describe('misc defaults and values', () => {
  it('WITNESS: fortisandbox accepts a valid email', async () => {
    expect((await lab('config system fortisandbox', 'set email "a@b.c"'))[1]).toBe('');
  });
  it('fortisandbox refuses a malformed email', async () => {
    const out = (await lab('config system fortisandbox', 'set email bogus'))[1];
    expect(out).toContain('bogus is not a valid email address.');
  });
  it('mobile-tunnel roaming-interface is a datasource', async () => {
    expect((await lab(...TUNNEL, 'set roaming-interface bogus'))[2]).toContain('entry not found in datasource');
  });
  it('mobile-tunnel home-agent refuses a bad address', async () => {
    expect((await lab(...TUNNEL, 'set home-agent 999.0.0.9'))[2]).toContain('invalid home agent address!');
  });
  it('WITNESS: mobile-tunnel accepts a valid lifetime', async () => {
    expect((await lab(...TUNNEL, 'set lifetime 300'))[2]).toBe('');
  });
  it('mobile-tunnel lifetime refuses 99999', async () => {
    expect((await lab(...TUNNEL, 'set lifetime 99999'))[2]).toContain('99999');
  });
  it('vdom-link type is ppp by default and takes ethernet', async () => {
    const out = await lab('config system vdom-link', 'edit "vl1"', 'show full', 'set type ethernet');
    expect(out[2]).toContain('set type ppp');
    expect(out[3]).toBe('');
  });
  it('vdom-link type refuses another word', async () => {
    expect((await lab('config system vdom-link', 'edit "vl1"', 'set type bogus'))[2]).toContain("command parse error before 'bogus'");
  });
});
