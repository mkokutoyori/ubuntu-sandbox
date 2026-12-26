/**
 * Probe — an access list shows a port by the name IOS gives it, and by its number when IOS has none.
 *
 * Measured before the change: `permit tcp any any eq www` was shown `eq 80` by `show access-lists` and by the
 * running configuration, while an IPv6 list showed names IOS does not know (`eq ssh`, `eq https`), because the two
 * families had two renderers; `eq chargen` or `eq netbios-ns` were refused.
 *
 * Authority: Cisco IOS Security Command Reference, Commands D to L, `deny`, the TCP and UDP port name tables
 * (official_docs/cisco/ios-security); the tables have neither ssh (22) nor https (443).
 *
 * Discrimination: 4 of the 5 cases fail before the change; the last one, the witness, passes either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';

async function routerWith(...lines: string[]): Promise<(command: string) => Promise<string>> {
  const router = new CiscoRouter('R1', 0, 0);
  router.powerOn();
  for (const line of ['enable', 'configure terminal', ...lines, 'end']) await router.executeCommand(line);
  return (command) => router.executeCommand(command);
}

describe('Cisco access lists: the names of the ports', () => {
  beforeEach(() => restoreProductionDefaults());

  it('shows www, domain and telnet whether the name or the number was typed', async () => {
    const run = await routerWith('ip access-list extended WEB', 'permit tcp any any eq www', 'permit udp any any eq 53', 'permit tcp any eq 23 any');
    const listed = await run('show access-lists');
    expect(listed).toContain('10 permit tcp any any eq www');
    expect(listed).toContain('20 permit udp any any eq domain');
    expect(listed).toContain('30 permit tcp any eq telnet any');
    expect(await run('show running-config')).toMatch(/permit tcp any any eq www/);
  });

  it('names a port after its protocol', async () => {
    const run = await routerWith('ip access-list extended SAME', 'permit tcp any any eq 514', 'permit udp any any eq 514', 'permit tcp any any range 20 21');
    const listed = await run('show access-lists');
    expect(listed).toContain('permit tcp any any eq cmd');
    expect(listed).toContain('permit udp any any eq syslog');
    expect(listed).toContain('permit tcp any any range ftp-data ftp');
  });

  it('accepts the names of the reference', async () => {
    const run = await routerWith('ip access-list extended NAMES', 'permit tcp any any eq chargen', 'permit udp any any eq netbios-ns');
    const listed = await run('show access-lists');
    expect(listed).toContain('eq chargen');
    expect(listed).toContain('eq netbios-ns');
  });

  it('gives an IPv6 list the same names, and no other', async () => {
    const run = await routerWith('ipv6 access-list SIX', 'permit tcp any any eq 80', 'permit tcp any any eq 22');
    const listed = await run('show ipv6 access-list');
    expect(listed).toContain('eq www');
    expect(listed).toContain('eq 22');
  });

  it('keeps the number of a port without a name (witness)', async () => {
    const run = await routerWith('ip access-list extended PLAIN', 'permit tcp any any eq 22', 'permit tcp any any eq 443', 'permit tcp any any eq 8080');
    const listed = await run('show access-lists');
    expect(listed).toContain('10 permit tcp any any eq 22');
    expect(listed).toContain('20 permit tcp any any eq 443');
    expect(listed).toContain('30 permit tcp any any eq 8080');
  });
});
