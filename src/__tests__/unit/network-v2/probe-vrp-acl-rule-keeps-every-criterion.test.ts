/**
 * Measured on R-ANCELIN of the IPsec book: `rule 40 permit tcp tcp-flag
 * established` was evaluated, then written back as `rule 40 permit tcp` by
 * `display acl` and `display current-configuration`. An exported topology
 * therefore came back with a rule that lets every TCP segment in. The same
 * silence covered icmp-type, dscp, precedence and tos.
 *
 * 8 of 9 cases fall before the fix (git stash on src/network). The one that
 * passes either way is the witness: a rule without any of these criteria.
 */
import { describe, it, expect } from 'vitest';
import { HuaweiRouter } from '@/network/devices/HuaweiRouter';

const RULES = [
  'permit tcp tcp-flag established',
  'permit tcp tcp-flag syn ack',
  'permit icmp icmp-type echo',
  'permit icmp icmp-type fragmentneeded-dfset',
  'deny icmp icmp-type 3 4',
  'permit ip dscp ef',
  'permit ip precedence 5',
  'permit ip tos 4',
] as const;

const configured = async (rule: string): Promise<string> => {
  const router = new HuaweiRouter('R1');
  for (const line of ['system-view', 'acl number 3100', `rule 5 ${rule}`, 'quit', 'quit']) {
    expect(await router.executeCommand(line)).not.toMatch(/Error|Unrecognized/);
  }
  return router.executeCommand('display current-configuration');
};

describe('a VRP advanced rule is written back with every criterion it evaluates', () => {
  it.each(RULES)('%s', async (rule) => {
    expect((await configured(rule)).split('\n')).toContain(` rule 5 ${rule}`);
  });

  it('witness: a rule on addresses and ports alone', async () => {
    const rule = 'permit udp source 10.0.0.0 0.0.0.255 destination-port eq 500';
    expect((await configured(rule)).split('\n')).toContain(` rule 5 ${rule}`);
  });
});
