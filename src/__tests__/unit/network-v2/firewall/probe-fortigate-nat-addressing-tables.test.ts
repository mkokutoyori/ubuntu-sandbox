/*
 * Probe: `firewall ip-translation`, `firewall ippool6`, `firewall vip6`, the 20-column prompt label, `proxy-address` host, and the
 * 0-65535 port-range of `internet-service-custom`, all captured on a real FortiOS 7.6.2 build3462 (answers copied verbatim).
 * The three tables are STORED and rendered, as the real box does; nothing translates with them (no SCTP traffic exists here, and the IPv6 data
 * plane has no NAT66/NPTv6 stage) — recorded in TODO.md, since the box accepts what the engine cannot honour. Only the checks the box makes at
 * `next` are evaluated (end < start, overlap, mandatory start/end/mapped address, NPTv6 prefixes).
 * Discriminated with `git stash push -- src/network/`: all 12 cases fall before the change (the three tables were absent, and the
 * prompt label, the proxy-address host check and the port-range bounds were wrong); no case passes either way.
 */
import { describe, it, expect } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';

function session() {
  const shell = new FortiGate('firewall-fortinet', 'FGT', 0, 0).getShell();
  return (...lines: string[]): string[] => lines.map(line => shell.execute(line));
}

describe('firewall ip-translation', () => {
  it('end below start is refused at next', () => {
    const out = session()('config firewall ip-translation', 'edit 2', 'set startip 1.1.1.1', 'next');
    expect(out[3]).toBe('The endip is smaller than the startip\nobject check operator error, -73, discard the setting\nCommand fail. Return code 1');
  });

  it('an overlapping range is refused and names the other entry', () => {
    const out = session()('config firewall ip-translation', 'edit 4', 'set startip 1.1.1.1', 'set endip 1.1.1.5', 'next',
      'edit 5', 'set startip 1.1.1.1', 'set endip 1.1.1.5', 'set map-startip 2.2.2.2', 'next');
    expect(out[9]).toBe('Overlapped IP translation with ID-4\nobject check operator error, -156, discard the setting\nCommand fail. Return code 1');
  });

  it('a valid range is accepted and rendered, the defaults are not', () => {
    const out = session()('config firewall ip-translation', 'edit 4', 'set startip 1.1.1.1', 'set endip 1.1.1.5', 'next', 'show');
    expect(out[5]).toBe('config firewall ip-translation\n    edit 4\n        set startip 1.1.1.1\n        set endip 1.1.1.5\n    next\nend');
  });

  it('an invalid address is refused', () => {
    const out = session()('config firewall ip-translation', 'edit 1', 'set startip 999.1.1.1');
    expect(out[2]).toBe("invalid ip address\n\nvalue parse error before '999.1.1.1'\nCommand fail. Return code -8");
  });
});

describe('firewall ippool6', () => {
  it('a missing end address is refused', () => {
    const out = session()('config firewall ippool6', 'edit "p6"', 'set startip 2001:db8::1', 'next');
    expect(out[3]).toBe('End ip must be set\nobject check operator error, -139, discard the setting\nCommand fail. Return code 1');
  });

  it('a missing start address is refused', () => {
    const out = session()('config firewall ippool6', 'edit "p6"', 'next');
    expect(out[2]).toBe('Start ip must be set\nobject check operator error, -139, discard the setting\nCommand fail. Return code 1');
  });

  it('nptv6 swaps the address range for two prefixes and demands them', () => {
    const out = session()('config firewall ippool6', 'edit "p8"', 'set type nptv6', 'show full', 'next');
    expect(out[3]).toContain('set internal-prefix ::/0');
    expect(out[3]).not.toContain('startip');
    expect(out[4]).toBe("NPTv6 prefix must be set\nnode_check_object fail! for internal-prefix ::/0\nAttribute 'internal-prefix' value '::/0' checking fail -139\nCommand fail. Return code 1");
  });
});

describe('firewall vip6', () => {
  it('a missing mapped address is refused at next', () => {
    const out = session()('config firewall vip6', 'edit "v6"', 'set extip 2001:db8::1', 'next');
    expect(out[3]).toBe("start-mapped-IP cannot be :: or FF:FF:FF:FF:FF:FF:FF:FF\nnode_check_object fail! for mappedip ::\nAttribute 'mappedip' value '::' checking fail -651\nCommand fail. Return code 1");
  });

  it('port attributes exist only once portforward is enabled', () => {
    const out = session()('config firewall vip6', 'edit "v7"', 'set extport 80', 'set portforward enable', 'set extport 80');
    expect(out[2]).toContain("command parse error before 'extport'\nCommand fail. Return code -61");
    expect(out[4]).toBe('');
  });
});

describe('what the three tables brought along', () => {
  it('a context label longer than 20 characters is cut to 16 + ~ + 3', () => {
    const shell = new FortiGate('firewall-fortinet', 'FGT', 0, 0).getShell();
    shell.execute('config firewall internet-service-custom');
    expect(shell.getPrompt()).toBe('FGT (internet-service~tom) # ');
    shell.execute('edit "zzisc1"');
    expect(shell.getPrompt()).toBe('FGT (zzisc1) # ');
  });

  it('a proxy-address of type url without host is refused', () => {
    const out = session()('config firewall proxy-address', 'edit "zzpa1"', 'set path "x"', 'next');
    expect(out[3]).toBe("Attribute 'host' MUST be set.\nCommand fail. Return code 1");
  });

  it('a port-range start of 0 is accepted and an end above 65535 refused with the 0-65535 range', () => {
    const out = session()('config firewall internet-service-custom', 'edit "zzisc1"', 'config entry', 'edit 1', 'set protocol 6', 'set port-range 1', 'config port-range', 'edit 1', 'set start-port 0', 'set end-port 70000');
    expect(out[8]).toBe('');
    expect(out[9]).toContain('must be in the range of 0-65535');
  });
});
