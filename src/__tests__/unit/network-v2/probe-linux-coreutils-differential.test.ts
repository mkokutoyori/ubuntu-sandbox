/**
 * Differential corpus (234 malformed or error-path coreutils, grep, sed, awk, find and bash builtin lines) replayed on a real ubuntu:22.04 container (coreutils 8.32, sed 4.8, mawk 1.3.4, bash 5.1, LANG=C.UTF-8, each line after a fixed file setup, output and exit status captured).
 * The simulator announces Ubuntu 22.04 yet several older probes pin the 24.04 wording (coreutils 9.4, find 4.9), so the quoting-style and version-dependent lines stay in the known list with that reason rather than being re-pinned here.
 * Measured before the fixes of this change: the second test falls (grep -A/-B/-C and -m validation, kill without operand, printf missing format character, date %q, awk exit status and unreadable file were wrong); the quoting edits tried first were reverted because 13 existing probes pin the other wording.
 * 32 divergences remain, each with its reason; a known one that now matches must leave the list (third test).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { LinuxPC } from '@/network/devices/LinuxPC';

const dir = 'src/__tests__/unit/network-v2/linux-fixtures/';
const corpus = readFileSync(dir + 'ubuntu-22.04-coreutils-corpus.txt', 'utf8').split('\n');
const capture: Array<{ index: number; command: string; output: string }> = JSON.parse(readFileSync(dir + 'ubuntu-22.04-coreutils-capture.json', 'utf8')).entries;
const known: Record<string, { command: string; reason: string }> = JSON.parse(readFileSync(dir + 'ubuntu-22.04-coreutils-known-divergences.json', 'utf8'));
const setup = 'umask 022; rm -rf /tmp/w; mkdir -p /tmp/w/d /tmp/w/e; printf \'alpha\\nbeta\\ngamma\\n\' > /tmp/w/a.txt; echo hi > /tmp/w/b.txt; : > /tmp/w/empty; ln -s /tmp/w/a.txt /tmp/w/link; cd /tmp/w';
const normalise = (text: string): string => text.replace(/[A-Z][a-z]{2} +\d+ +\d\d:\d\d/g, '<date>').trimEnd();

async function replay(): Promise<Array<{ index: number; command: string; real: string; simulated: string }>> {
  const rows = [];
  for (const entry of capture) {
    const machine = new LinuxPC('linux-pc', 'PC1', 0, 0);
    await machine.executeCommand(setup);
    const output = await machine.executeCommand(`{ ${entry.command} ; } 2>&1; echo rc=$?`);
    rows.push({ index: entry.index, command: entry.command, real: normalise(entry.output), simulated: normalise(output) });
  }
  return rows;
}

describe('Linux coreutils differential against ubuntu:22.04', () => {
  it('the capture lines up with the corpus', () => {
    expect(capture.length).toBe(corpus.filter(line => line !== '').length);
    expect(capture.every(entry => corpus[entry.index] === entry.command)).toBe(true);
  });

  it('every line matches the container outside the known divergences', async () => {
    const unexpected = (await replay()).filter(row => row.real !== row.simulated && known[String(row.index)] === undefined);
    expect(unexpected.map(row => `${row.index} ${row.command}`)).toEqual([]);
  }, 600000);

  it('a known divergence that now matches must leave the list', async () => {
    const stale = (await replay()).filter(row => row.real === row.simulated && known[String(row.index)] !== undefined);
    expect(stale.map(row => `${row.index} ${row.command}`)).toEqual([]);
  }, 600000);
});
