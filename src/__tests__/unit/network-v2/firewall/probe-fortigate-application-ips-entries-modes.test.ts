/**
 * Measured on the real FortiOS 7.6.2 box (corpus app, 36 lines): an application control entry names its applications by numeric id (any unsigned 32-bit value, the database is not consulted at set time), carries risk, log-packet, rate-*, session-ttl and quarantine, and shows protocols, vendor, technology, behavior and popularity filters only while no application is set; an IPS sensor entry is either a filter entry (location, severity, protocol, os, application, default-action, default-status, cve, vuln-type, last-modified) or, once `rule` names signatures, a rule entry that carries rate-count, rate-duration, rate-mode and rate-track (the filter attributes then answer `command parse error`); quarantine-expiry is shown only for `quarantine attacker` and must read like 5m or 1d2h.
 * The ids of HTTP.BROWSER, SSL, SSH, FTP and SMTP come from the box's `set application ?` listing and drive the evaluation; any other id never matches (fails closed). The attributes without an engine here (rate tracking, quarantine, packet capture) are stored and rendered, as the real box accepts them (TODO.md).
 * Before the fix all 9 cases fall (the numeric id syntax and the entry modes did not exist; the 13 other application corpus lines closed by the same change are pinned by the corpus itself, 61 known divergences before and 25 after).
 */
import { describe, it, expect } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';

const open = async (...lines: string[]): Promise<FortiGate> => {
  const firewall = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  for (const line of lines) await firewall.executeCommand(line);
  return firewall;
};

describe('application list entry', () => {
  it('names applications by id and refuses what is not an unsigned integer', async () => {
    const firewall = await open('config application list', 'edit "l"', 'config entries', 'edit 1', 'set application 15893 15895');
    expect(await firewall.executeCommand('show')).toContain('set application 15893 15895');
    expect(await firewall.executeCommand('set application bogus')).toContain('invalid unsigned integer value: bogus');
  });

  it('shows the filters of an entry without application, and its defaults', async () => {
    const firewall = await open('config application list', 'edit "l"', 'config entries', 'edit 1');
    const shown = await firewall.executeCommand('show full');
    expect(shown).toContain('set protocols all');
    expect(shown).toContain('set popularity 1 2 3 4 5');
    expect(shown).toContain('set session-ttl 0');
    expect(shown).toContain('set quarantine none');
  });

  it('accepts risk, log-packet, session-ttl and quarantine', async () => {
    const firewall = await open('config application list', 'edit "l"', 'config entries', 'edit 1', 'set application 15893');
    for (const line of ['set risk 3 4', 'set log-packet enable', 'set rate-count 10', 'set session-ttl 60', 'set quarantine attacker']) {
      expect(await firewall.executeCommand(line)).toBe('');
    }
    expect(await firewall.executeCommand('set quarantine-expiry 60')).toContain('node_check_object fail! for quarantine-expiry 60');
    expect(await firewall.executeCommand('set quarantine-expiry 1d2h')).toBe('');
  });

  it('a known id is rendered back in the entry', async () => {
    const firewall = await open('config application list', 'edit "l"', 'config entries', 'edit 1', 'set application 15893', 'set action block', 'next', 'end', 'next', 'end');
    expect(await firewall.executeCommand('show')).toContain('set application 15893');
  });
});

describe('ips sensor entry modes', () => {
  const entry = (...extra: string[]) => open('config ips sensor', 'edit "s"', 'config entries', 'edit 1', ...extra);

  it('a filter entry refuses rate-count', async () => {
    const firewall = await entry();
    expect(await firewall.executeCommand('set rate-count 10')).toContain("command parse error before 'rate-count'");
  });

  it('a rule entry accepts rate-count and refuses the filter attributes', async () => {
    const firewall = await entry('set rule 1');
    expect(await firewall.executeCommand('set rate-count 10')).toBe('');
    expect(await firewall.executeCommand('set location server')).toContain("command parse error before 'location'");
    const shown = await firewall.executeCommand('show full');
    expect(shown).toContain('set rate-duration 60');
    expect(shown).not.toContain('set location');
  });

  it('a filter entry shows its filters and unsets last-modified', async () => {
    const shown = await (await entry()).executeCommand('show full');
    expect(shown).toContain('set location all');
    expect(shown).toContain('unset last-modified');
  });

  it('quarantine-expiry appears with quarantine attacker', async () => {
    const firewall = await entry('set quarantine attacker');
    expect(await firewall.executeCommand('show full')).toContain('set quarantine-expiry 5m');
  });

  it('the sensor accepts the settings the box accepts', async () => {
    const firewall = await open('config ips sensor', 'edit "s"');
    for (const line of ['set block-malicious-url enable', 'set scan-botnet-connections block', 'set extended-log enable']) {
      expect(await firewall.executeCommand(line)).toBe('');
    }
  });
});
