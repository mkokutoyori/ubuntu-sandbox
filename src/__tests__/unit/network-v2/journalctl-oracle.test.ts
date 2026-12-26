/*
 * The machine carries systemd 249.11, the binary recorded here is 255.4: every recording is brought back to 249 by `expected249`, which rewrites only what
 * journalctl.c and logs-show.c of 249.11 (systemd-stable) write differently (removed option and output mode, zone offset of short-iso, no __SEQNUM, the lines
 * of --list-boots, message wording). `replayedElsewhere` names the invocations whose 249 entry selection cannot be derived from a 255 recording (the seeks of
 * --cursor, --since/--until with -n, -g with -n, -n +N, --no-tail with -n, a boot ID with an offset, --list-boots --utc, the ellipsis of a short-iso line) or whose text is 249's own (--help, --version); probe-journalctl-follows-249.test.ts checks those against the source.
 * Oracle: journalctl 255.4 (Ubuntu 24.04 binary).  scripts/oracle/record_journal_corpus.py runs the real systemd-journald
 * three times (three boot ids and clocks, senders placed in cgroups so _SYSTEMD_UNIT resolves) and scripts/oracle/record_journalctl.py
 * replays hundreds of journalctl invocations over that offline journal with --directory, the realtime clock and TZ pinned by
 * scripts/oracle/last_shim.c.  The entries of the corpus, with their field order recovered from -o verbose, are loaded into
 * a JournalctlHost and the same argv is replayed through runJournalctl; stdout, stderr and the exit status are compared.
 * Measured before the port (module absent, git stash push -u -- src/network): every case falls.
 * Comparisons that are not byte for byte, each for a reason of the binary and not of the port: the JSON modes compare the
 * parsed entries, because the real tool walks a hash map seeded at random and emits the keys in a different order on every
 * run; -N compares the sorted set of names for the same reason (the real order is the hash table's).
 * Two cases read file internals that the port does not model: --header is replayed from the counters printed by the binary (the
 * formatting is checked, the counters are inputs) and --verify is compared on its PASS lines only: the real offline files are not part of the fixture, so each
 * listed file is replaced by an empty journal written by JournalImage (the byte-level verification itself is probed in journal-verify-oracle.test.ts).
 * Not recorded because they would change the machine (--rotate, --flush, --sync, --vacuum-*, --setup-keys) or print a random value
 * (--new-id128).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { runJournalctl, type JournalctlHost, type JournalFileInfo, type PathStat } from '@/network/devices/linux/journal/JournalctlTool';
import { bytesToFileText } from '@/crypto/encoding';
import { JournalImage } from '@/network/devices/linux/journal/format/JournalImage';
import { REGULAR_FORMAT } from '@/network/devices/linux/journal/format/JournalLayout';
import { systemdCatalog } from '@/network/devices/linux/journal/Catalog';
import type { JournalRecord } from '@/network/devices/linux/journal/JournalRecord';

interface RecordedEntry {
  cursor: string;
  realtime: number;
  monotonic: number;
  seqnum: number;
  seqnumId: string;
  bootId: string;
  fields: Array<[string, string]>;
}
interface Recorded {
  zone: string;
  args: string[];
  stdout: string;
  stderr: string;
  exitCode: number;
  cursorFile?: { before: string; after: string };
}

const fixture = JSON.parse(readFileSync('src/__tests__/support/oracle/audit-tools/journalctl-255.4.json', 'utf8')) as { now: number; entries: RecordedEntry[]; results: Recorded[] };
const DIRECTORY = '/tmp/jcorpus/journal';
const EMPTY_JOURNAL_SIZE = 8 * 1024 * 1024;
const EMPTY_JOURNAL = (() => {
  const image = new JournalImage({
    format: REGULAR_FORMAT,
    identity: { fileId: new Uint8Array(16).fill(1), machineId: new Uint8Array(16).fill(2), seqnumId: new Uint8Array(16).fill(3) },
    dataTableItems: 64, compressEnabled: false, sealed: false, allocate: () => EMPTY_JOURNAL_SIZE,
  }).snapshot();
  const padded = new Uint8Array(EMPTY_JOURNAL_SIZE);
  padded.set(image);
  return bytesToFileText(padded);
})();

const records: JournalRecord[] = fixture.entries.map(entry => ({
  fields: entry.fields.map(([name, value]) => [name, Uint8Array.from(Buffer.from(value, 'base64'))] as const),
  realtimeUsec: entry.realtime,
  monotonicUsec: entry.monotonic,
  seqnum: entry.seqnum,
  seqnumId: entry.seqnumId,
  bootId: entry.bootId,
  xorHash: /;x=([0-9a-f]+)$/.exec(entry.cursor)![1],
}));

function parseHeaders(output: string): JournalFileInfo[] {
  return output.split('\n\n').filter(block => block.trim() !== '').map(block => {
    const get = (label: string): string => new RegExp(`^${label}: (.*)$`, 'm').exec(block)![1];
    const stamp = (label: string): number => parseInt(/\(([0-9a-f]+)\)$/.exec(get(label))![1], 16);
    const flags = (label: string): string[] => (new RegExp(`^${label}:(.*)$`, 'm').exec(block)![1].trim().split(' ').filter(word => word !== ''));
    const spanUsec = /\(([0-9a-f]+)\)$/.exec(get('Tail monotonic timestamp'))![1];
    return {
      path: get('File path'), fileId: get('File ID'), machineId: get('Machine ID'), bootId: get('Boot ID'), seqnumId: get('Sequential number ID'),
      state: get('State') as JournalFileInfo['state'], compatibleFlags: flags('Compatible flags'), incompatibleFlags: flags('Incompatible flags'),
      headerSize: Number(get('Header size')), arenaSize: Number(get('Arena size')), dataHashTableSize: Number(get('Data hash table size')),
      fieldHashTableSize: Number(get('Field hash table size')), rotateSuggested: get('Rotate suggested') === 'yes',
      headSeqnum: Number(get('Head sequential number').split(' ')[0]), tailSeqnum: Number(get('Tail sequential number').split(' ')[0]),
      headRealtime: stamp('Head realtime timestamp'), tailRealtime: stamp('Tail realtime timestamp'), tailMonotonic: parseInt(spanUsec, 16),
      objects: Number(get('Objects')), entries: Number(get('Entry objects')), data: Number(get('Data objects')), fields: Number(get('Field objects')),
      tags: Number(get('Tag objects')), entryArrays: Number(get('Entry array objects')), fieldHashChainDepth: Number(get('Deepest field hash chain')),
      dataHashChainDepth: Number(get('Deepest data hash chain')), diskUsageBytes: 8 * 1024 * 1024,
    };
  });
}

function hostFor(zone: string, files: Map<string, string>, journalFiles: JournalFileInfo[] = []): JournalctlHost {
  return {
    files: () => journalFiles,
    varlink: () => ({ connectErrno: 'ECONNREFUSED' }),
    vacuum: () => [],
    flushed: () => true,
    newId128: () => '628b450012204471862fd18115d15fd4',
    records: () => records,
    journalDirectory: () => DIRECTORY,
    hasJournalFiles: () => true,
    nowUsec: () => fixture.now * 1_000_000,
    zoneName: () => zone,
    uid: () => 0,
    canReadJournal: () => true,
    currentBootId: () => '6ad7c9e62bea48b2818fa072a4931be8',
    columns: () => 80,
    hasPersistentStorage: () => true,
    statPath: (path): PathStat => {
      if (path === '/usr/bin/python3.11') return { kind: 'regular', executable: true, interpreter: null, interpreterIsLink: false, name: 'python3.11' };
      if (path === '/dev/null') return { kind: 'device', matches: ['_KERNEL_DEVICE=c1:3'] };
      if (path.startsWith('/nonexistent')) return { errno: 'ENOTDIR' };
      return { errno: 'ENOENT' };
    },
    readFile: path => files.get(path) ?? (path.endsWith('.journal') ? EMPTY_JOURNAL : null),
    writeFile: (path, content) => {
      files.set(path, content);
      return null;
    },
    catalog: () => systemdCatalog(),
    locale: () => ({ messages: 'C', utf8: false }),
    updateCatalog: () => null,
    diskUsageBytes: () => 25165824,
  };
}

const text = (value: string): string => Buffer.from(value, 'base64').toString('utf8');

function canonicalJson(output: string, mode: string): unknown {
  output = output.replace(/^-- cursor: .*\n/m, '');
  if (/^\[/.test(output.replace(/^(data: |\x1e)/, ''))) return JSON.parse(output.replace(/^(data: |\x1e)/, ''));
  const body = mode === 'json-sse' ? output.split('\n\n').filter(piece => piece !== '').map(piece => piece.replace(/^data: /, ''))
    : mode === 'json-seq' ? output.split('\x1e').filter(piece => piece !== '') : mode === 'json-pretty' ? splitPretty(output) : output.split('\n').filter(piece => piece !== '');
  return body.map(piece => JSON.parse(piece));
}

function splitPretty(output: string): string[] {
  const pieces: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < output.length; i++) {
    if (output[i] === '"') {
      i++;
      while (output[i] !== '"') i += output[i] === '\\' ? 2 : 1;
    } else if (output[i] === '{') depth++;
    else if (output[i] === '}' && --depth === 0) {
      pieces.push(output.slice(start, i + 1));
      start = i + 1;
    }
  }
  return pieces;
}

const jsonModes = ['json', 'json-pretty', 'json-sse', 'json-seq'];

const has = (args: readonly string[], ...names: string[]): boolean => args.some(arg => names.some(name => arg === name || arg.startsWith(`${name}=`)));
const outputModeOf = (args: readonly string[]): string => {
  const at = args.lastIndexOf('-o');
  return at >= 0 ? args[at + 1] ?? '' : args.find(arg => arg.startsWith('--output='))?.slice('--output='.length) ?? '';
};
const limitsLines = (args: readonly string[]): boolean => has(args, '-n', '--lines');
const replayedElsewhere = (args: readonly string[]): boolean => has(args, '-c', '--cursor', '--after-cursor', '--cursor-file', '--version', '--help', '-h', '--machine', '--root')
  || (has(args, '--no-tail') && limitsLines(args))
  || (limitsLines(args) && (has(args, '-S', '--since', '-U', '--until', '-g', '--grep') || args.some(arg => /^(--lines=)?\+\d+$/.test(arg))))
  || args.some(arg => /^\w{32}[-+]\d+$/.test(arg)) || (args.includes('--list-boots') && (jsonModes.includes(outputModeOf(args)) || has(args, '--utc')))
  || (outputModeOf(args).startsWith('short-iso') && has(args, '--no-full'));

function expected249({ args, stdout, stderr, exitCode }: Recorded): { stdout: string; stderr: string; exitCode: number } {
  const refused = (message: string) => ({ stdout: '', stderr: `${message}\n`, exitCode: 1 });
  if (has(args, '--truncate-newline')) return refused("journalctl: unrecognized option '--truncate-newline'");
  if (outputModeOf(args) === 'short-delta') return refused("Unknown output format 'short-delta'.");
  const out = (outputModeOf(args).startsWith('short-iso') ? text(stdout).replace(/^ (?= {8})/gm, '') : text(stdout)).replace(/^(\d{4}-\d\d-\d\dT[\d:.]+[-+]\d\d):(\d\d) /gm, '$1$2 ').replace(/^__SEQNUM(_ID)?=.*\n/gm, '').replace(/^short-delta\n/m, '');
  const err = text(stderr).replace(/^Failed to parse --lines='(.*)'\.$/m, "Failed to parse lines '$1'")
    .replace(/^No journal boot entry found from the specified boot (?:offset|ID) \((.*)\)\.$/m, 'Data from the specified boot ($1) is not available: No such boot ID in journal')
    .replace('--cursor=, and --after-cursor=.', '--cursor=, and --after-cursor.').replace('either --reverse or --follow, not both', 'either --reverse= or --follow=, not both');
  return { stdout: args.includes('--list-boots') && exitCode === 0 ? bootLines(out) : out, stderr: err, exitCode };
}

function withoutSequenceNumbers(entries: unknown): unknown {
  return (entries as Record<string, unknown>[]).map(({ __SEQNUM: _number, __SEQNUM_ID: _source, ...entry }) => entry);
}

function bootLines(table: string): string {
  const rows = [...table.matchAll(/^ *(-?\d+) (\w{32}) (\w{3} \S+ \S+ \S+) +(\w{3} .*?) *$/gm)].sort((a, b) => Number(a[1]) - Number(b[1]));
  return rows.map(([, index, id, first, last]) => `${index.padStart(2)} ${id} ${first}—${last}\n`).join('');
}

describe('journalctl 249 against the recordings of 255.4', () => {
  it('replays a witness set', () => {
    expect(fixture.results.length).toBeGreaterThan(900);
    expect(fixture.results.filter(r => r.exitCode !== 0).length).toBeGreaterThan(40);
    expect(fixture.results.filter(r => r.exitCode === 0 && text(r.stdout).length > 0).length).toBeGreaterThan(600);
  });
  it('keeps most of the recordings', () => {
    expect(fixture.results.filter(({ args }) => !replayedElsewhere(args)).length).toBeGreaterThan(850);
  });
  for (const recorded of fixture.results.filter(({ args }) => !replayedElsewhere(args))) {
    const label = `${recorded.zone} ${recorded.args.join(' ')}`;
    it(label, () => {
      const files = new Map<string, string>();
      if (recorded.cursorFile) files.set('/cursor-file', recorded.cursorFile.before);
      const infos = recorded.args.includes('--header') ? parseHeaders(text(recorded.stdout)) : recorded.args.includes('--verify')
        ? [...text(recorded.stderr).matchAll(/^PASS: (.*)$/gm)].map(match => ({ path: match[1], compatibleFlags: [] } as unknown as JournalFileInfo)) : [];
      const result = runJournalctl(hostFor(recorded.zone, files, infos), [`--directory=${DIRECTORY}`, '--no-pager', ...recorded.args.map(a => a.replace('@CF@', '/cursor-file'))]);
      const expected = expected249(recorded);
      const mode = outputModeOf(recorded.args);
      expect(result.exitCode).toBe(expected.exitCode);
      expect(result.stderr).toBe(recorded.args.includes('--verify') ? expected.stderr.split('\n').filter(line => line.startsWith('PASS: ')).join('\n') + '\n' : expected.stderr);
      if (jsonModes.includes(mode) && expected.exitCode === 0) {
        expect(result.stdout.match(/^-- cursor: .*$/m)?.[0]).toBe(expected.stdout.match(/^-- cursor: .*$/m)?.[0]);
        expect(canonicalJson(result.stdout, mode)).toEqual(withoutSequenceNumbers(canonicalJson(expected.stdout, mode)));
      } else if (recorded.args.includes('-N') || recorded.args.includes('--fields')) {
        expect(result.stdout.split('\n').sort()).toEqual(expected.stdout.split('\n').sort());
      } else expect(result.stdout).toBe(expected.stdout);
    });
  }
});
