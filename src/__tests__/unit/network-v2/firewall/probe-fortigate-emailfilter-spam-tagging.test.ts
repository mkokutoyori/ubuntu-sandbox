/**
 * Measured on the real FortiOS 7.6.2 box (corpus utm3 119-125 and a follow-up capture): the protocol blocks of an
 * emailfilter profile carry `action`, `tag-type`, `tag-msg` (imap, pop3, smtp) plus `hdrip`, `local-override` (smtp)
 * only while the profile has `spam-filtering enable`; `log-all` is always there. Defaults: smtp action discard, imap and
 * pop3 action tag, tag-type `subject spaminfo`, tag-msg `Spam`. Before the fix 5 of the 9 cases fall (the nested show full and get included); the WITNESSES
 * (log-all is always settable, a hidden attribute is refused while spam-filtering is off) pass either way.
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

const OPEN = ['config emailfilter profile', 'edit "ef1"'];

describe('emailfilter spam tagging', () => {
  it('WITNESS: log-all is settable without spam filtering', async () => {
    const out = await lab(...OPEN, 'config smtp', 'set log-all enable');
    expect(out[3]).toBe('');
  });
  it('WITNESS: action is refused while spam-filtering is disabled', async () => {
    const out = await lab(...OPEN, 'config smtp', 'set action tag');
    expect(out[3]).toContain("command parse error before 'action'");
  });
  it('action is accepted once spam-filtering is enabled', async () => {
    const out = await lab(...OPEN, 'set spam-filtering enable', 'config smtp', 'set action tag');
    expect(out[4]).toBe('');
  });
  it('a bad action names the value', async () => {
    const out = await lab(...OPEN, 'set spam-filtering enable', 'config smtp', 'set action bogus');
    expect(out[4]).toContain("command parse error before 'bogus'");
  });
  it('tag-type, tag-msg, hdrip and local-override are accepted on smtp', async () => {
    const out = await lab(...OPEN, 'set spam-filtering enable', 'config smtp',
      'set tag-type subject', 'set tag-msg "spam"', 'set hdrip enable', 'set local-override enable');
    expect(out.slice(4)).toEqual(['', '', '', '']);
  });
  it('smtp defaults to discard, imap to tag', async () => {
    const smtp = await lab(...OPEN, 'set spam-filtering enable', 'config smtp', 'get');
    expect(smtp[4]).toContain('action              : discard');
    const imap = await lab(...OPEN, 'set spam-filtering enable', 'config imap', 'get');
    expect(imap[4]).toContain('action              : tag');
    expect(imap[4]).toContain('tag-type            : subject spaminfo');
  });
  it('imap has no hdrip', async () => {
    const out = await lab(...OPEN, 'set spam-filtering enable', 'config imap', 'set hdrip enable');
    expect(out[4]).toContain("command parse error before 'hdrip'");
  });
  it('disabling spam-filtering hides them again', async () => {
    const out = await lab(...OPEN, 'set spam-filtering enable', 'set spam-filtering disable', 'config smtp', 'set action tag');
    expect(out[5]).toContain("command parse error before 'action'");
  });
  it('show full inside a nested block prints the block', async () => {
    const out = await lab(...OPEN, 'set spam-filtering enable', 'config smtp', 'show full');
    expect(out[4]).toContain('config smtp');
    expect(out[4]).toContain('set hdrip disable');
  });
});
