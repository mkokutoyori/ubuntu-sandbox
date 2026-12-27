/**
 * Differential corpora of error-path command lines replayed on a real ubuntu:24.04 container (coreutils 9.4, sed 4.9, bash 5.2.21, find 4.9, mawk 1.3.4, LANG=en_US.UTF-8, uid 1000), the release the simulator's bash builtins and coreutils probes model.
 * `coreutils` (234 lines: coreutils, grep, sed, awk, find, bash builtins, each after a fixed file setup, wrapped as `{ cmd ; } 2>&1; echo rc=$?`) and `shell` (349 lines: bash syntax errors, builtins, text and system tools, run as `bash -c`, the status read back separately).
 * Fixed here: grep -A/-B/-C and -m validation, kill without operand, printf missing format character, date %q, awk exit status and unreadable file, the invalid-option gate of trap/unset/mapfile/readarray/export with the usage line taken from the help topic, read -t/-n/identifier checks, mapfile -n, getopts usage, set -o status, export -f of an unknown function, declare usage.
 * The coreutils corpus is replayed on the day it was captured (its `date +%Y%m%d%q` line reads 20261211), with only Date faked.
 * Measured before the fixes: the second test falls on every one of those lines. Known divergences are named with a reason; a known one that now matches must leave the list (third test). Quoting-style lines are the same messages that 13 older probes pin the other way round: arbitration is recorded in TODO.md.
 * `network` (172 lines): run with stdout and stderr apart, then joined as the capture was; version strings, times, ids and the DNS answer codes are masked (`_network-corpus-replay.ts`). On the commit before (2df14e25b) 104 lines differed, 11 remain: 9 are limits of the capture container, two are words of a later iputils.
 * `shell` is replayed through `bash -c` as it was captured: a line typed at the prompt words its syntax errors without `-c: line N:`. The capture dropped the `line N:` of the other diagnostics.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'fs';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { replayWithSeparateStreams, withoutVolatileValues } from './_network-corpus-replay';

const dir = 'src/__tests__/unit/network-v2/linux-fixtures/';
const setup = 'umask 022; rm -rf /tmp/w; mkdir -p /tmp/w/d /tmp/w/e; printf \'alpha\\nbeta\\ngamma\\n\' > /tmp/w/a.txt; echo hi > /tmp/w/b.txt; : > /tmp/w/empty; ln -s /tmp/w/a.txt /tmp/w/link; cd /tmp/w';
const normalise = (text: string): string => text.replace(/[A-Z][a-z]{2} +\d+ +\d\d:\d\d/g, '<date>').replace(/\bubuntu\b/g, 'user').replace(/^bash: line \d+: /gm, 'bash: ').trimEnd();

interface Entry { index: number; command: string; output: string }

const CAPTURE_DAYS: Readonly<Record<string, string>> = { coreutils: '2026-12-11T12:00:00Z' };

type Replay = 'merged' | 'status' | 'streams';

async function replay(name: string, wrapped: Replay) {
  const captureDay = CAPTURE_DAYS[name];
  if (captureDay === undefined) return replayCapture(name, wrapped);
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(captureDay) });
  try {
    return await replayCapture(name, wrapped);
  } finally {
    vi.useRealTimers();
  }
}

async function replayCapture(name: string, wrapped: Replay) {
  const comparable = wrapped === 'streams' ? withoutVolatileValues : normalise;
  const capture: Entry[] = JSON.parse(readFileSync(`${dir}ubuntu-24.04-${name}-capture.json`, 'utf8')).entries;
  const rows = [];
  for (const entry of capture) {
    const machine = new LinuxPC('linux-pc', 'PC1', 0, 0);
    await machine.executeCommand(setup);
    let text: string;
    if (wrapped === 'streams') text = await replayWithSeparateStreams(machine, entry.command);
    else if (wrapped === 'merged') text = await machine.executeCommand(`{ ${entry.command} ; } 2>&1; echo rc=$?`);
    else {
      const got = (await Promise.race([machine.executeCommand(`bash -c '${entry.command.replace(/'/g, `'\\''`)}'`), new Promise<string>(resolve => setTimeout(() => resolve('<timeout>'), 8000))])).trimEnd();
      text = got + (got ? '\n' : '') + (await machine.executeCommand('echo rc=$?'));
    }
    rows.push({ index: entry.index, command: entry.command, real: comparable(entry.output), simulated: comparable(text) });
  }
  return rows;
}

describe.each([['coreutils', 'merged'], ['shell', 'status'], ['network', 'streams']] as const)('Linux %s differential against ubuntu:24.04', (name, wrapped) => {
  const known: Record<string, { command: string; reason: string }> = JSON.parse(readFileSync(`${dir}ubuntu-24.04-${name}-known-divergences.json`, 'utf8'));

  it('the capture lines up with the corpus', () => {
    const corpus = readFileSync(`${dir}ubuntu-24.04-${name}-corpus.txt`, 'utf8').split('\n');
    const capture: Entry[] = JSON.parse(readFileSync(`${dir}ubuntu-24.04-${name}-capture.json`, 'utf8')).entries;
    expect(capture.length).toBe(corpus.filter(line => line !== '').length);
    expect(capture.every(entry => corpus[entry.index] === entry.command)).toBe(true);
  });

  it('every line matches the container outside the known divergences', async () => {
    const unexpected = (await replay(name, wrapped)).filter(row => row.real !== row.simulated && known[String(row.index)] === undefined);
    expect(unexpected.map(row => `${row.index} ${row.command}`)).toEqual([]);
  }, 900000);

  it('a known divergence that now matches must leave the list', async () => {
    const stale = (await replay(name, wrapped)).filter(row => row.real === row.simulated && known[String(row.index)] !== undefined);
    expect(stale.map(row => `${row.index} ${row.command}`)).toEqual([]);
  }, 900000);
});
