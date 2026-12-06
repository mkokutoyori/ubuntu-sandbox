/*
 * Probe: the simulator against a REAL FortiOS. `fixtures/fortios-syntax-corpus.txt` holds 303 commands made of syntax errors, malformed
 * lines, values out of range, wrong contexts and a few valid forms; `fixtures/fortios-7.6.2-syntax-capture.json` is the transcript the
 * same lines produced on a FortiGate-VM64-KVM v7.6.2 build3462 (the vrnetlab image, QEMU, over SSH), prompt included. The corpus is
 * replayed in order on a FortiGate (hints off: the NOTE lines are the simulator's own teaching layer) and every answer must equal the
 * capture, the prompt too. The captured transcript is the authority (rule 8), not the vendor documentation.
 *
 * Measured before the change: 225 of 298 aligned answers differed. Fixed: the whole error taxonomy (`Unknown action 0` alone for a command
 * outside its context, `command parse error before '<word>'` with the right word and return code -61 or 1 for `config`, `no object in the
 * end` / `incomplete command in the end` with -160, integer, range, enum, ip, netmask and length errors with their own texts and codes
 * -651, -61, -8, -9, -1, `new entry '<key>' added`, `entry is not found in table`, `delete table entry <key> unset oper error ret=-3`,
 * `Attribute '<name>' MUST be set.` with a discarded entry, `node_check_object fail!` for interface references, CIDR and non-contiguous
 * masks on an address, case-sensitive verbs, `get <table> <key>` refused). What is left (48 answers) is listed with its reason in
 * `fixtures/fortios-7.6.2-syntax-known-divergences.json` and is a ratchet: an answer that starts to match must leave the list.
 *
 * Witness: the first 20 answers (all error taxonomy) are asserted equal outright, so an empty replay cannot pass.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { setHintsEnabled } from '@/network/devices/firewall/vendors/fortios/FortiMessages';
import '../../new_firewall/fortigateBatteryHarness';

interface CapturedAnswer { index: number; command: string; prompt: string; output: string | null }
const FIXTURES = join(__dirname, 'fixtures');
const corpus = readFileSync(join(FIXTURES, 'fortios-syntax-corpus.txt'), 'utf8').split('\n').filter((line) => line !== '');
const capture = (JSON.parse(readFileSync(join(FIXTURES, 'fortios-7.6.2-syntax-capture.json'), 'utf8')) as { entries: CapturedAnswer[] }).entries;
const known = JSON.parse(readFileSync(join(FIXTURES, 'fortios-7.6.2-syntax-known-divergences.json'), 'utf8')) as Record<string, { command: string; reason: string }>;

const normalise = (text: string): string => text.trim().split('\n').map((line) => line.trimEnd()).join('\n');

beforeEach(() => { setHintsEnabled(false); });

async function replay(): Promise<Map<number, { prompt: string; output: string }>> {
  const fortigate = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  for (const line of ['config system global', 'set hostname vr-fortinet', 'end']) await fortigate.executeCommand(line);
  const answers = new Map<number, { prompt: string; output: string }>();
  for (const [index, command] of corpus.entries()) {
    const prompt = fortigate.getPrompt().trim();
    answers.set(index, { prompt, output: normalise(await fortigate.executeCommand(command)) });
  }
  return answers;
}

describe('the simulator answers like a real FortiOS 7.6.2 to malformed and misplaced commands', () => {
  it('the corpus and the capture line up', () => {
    expect(corpus.length).toBe(303);
    expect(capture.length).toBeGreaterThan(290);
    expect(capture.every((answer) => corpus[answer.index] === answer.command)).toBe(true);
  });

  it('every answer outside the known divergences equals the capture, prompt included', async () => {
    const answers = await replay();
    const wrong = capture
      .filter((answer) => answer.output !== null && known[String(answer.index)] === undefined)
      .filter((answer) => {
        const mine = answers.get(answer.index)!;
        return mine.output !== answer.output || mine.prompt !== answer.prompt;
      })
      .map((answer) => `${answer.index}: ${answer.command}`);
    expect(wrong).toEqual([]);
  }, 120_000);

  it('a known divergence that now matches must leave the list', async () => {
    const answers = await replay();
    const stale = capture
      .filter((answer) => answer.output !== null && known[String(answer.index)] !== undefined)
      .filter((answer) => {
        const mine = answers.get(answer.index)!;
        return mine.output === answer.output && mine.prompt === answer.prompt;
      })
      .map((answer) => `${answer.index}: ${answer.command}`);
    expect(stale).toEqual([]);
  }, 120_000);

  it('witness: the first twenty answers, all error taxonomy, are asserted equal outright', async () => {
    const answers = await replay();
    const firstTwenty = capture.filter((answer) => answer.output !== null && answer.index < 30).slice(0, 20);
    expect(firstTwenty.length).toBe(20);
    for (const answer of firstTwenty) {
      if (known[String(answer.index)] !== undefined) continue;
      expect(answers.get(answer.index)!.output, answer.command).toBe(answer.output);
    }
    expect(firstTwenty.filter((answer) => /Command fail|Unknown action/.test(answer.output ?? '')).length).toBeGreaterThan(10);
  }, 120_000);
});
