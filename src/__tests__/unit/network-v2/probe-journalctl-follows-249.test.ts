/**
 * Probe — journalctl speaks as systemd 249.11, the version of the machine.
 *
 * Source: systemd-stable v249.11, src/journal/journalctl.c (help, options, boots, seeks, messages), src/shared/logs-show.c (short-iso, verbose, export),
 * src/shared/output-mode.c, src/shared/id128-print.c, src/journal/journald-server.c (no _RUNTIME_SCOPE, added in 252). 249.11 prints
 * "-- Journal begins at" only when debugging, unlike the v249 tag.
 *
 * Measured before: `journalctl --version` announced 255.4-1ubuntu8.14 on a machine whose dpkg, systemctl and boot banner say 249.11-0ubuntu3, and
 * the tool followed 255: help in seven sections, --truncate-newline, --image-policy, -n +N, short-delta, a table for --list-boots, -f and -e limited to the
 * current boot, a time zone written +00:00.
 *
 * Discriminated against the parent commit: 11 of the 13 cases fall. Passing either way: the WITNESS, a plain `-t` selection in the short mode, and the
 * NON-REGRESSION of --cursor and --after-cursor, whose skip is written differently in 249 but ends at the same entries when the cursor exists.
 */
import { describe, it, expect } from 'vitest';
import { runJournalctl, type JournalctlHost } from '@/network/devices/linux/journal/JournalctlTool';
import { cursorOf, type JournalRecord } from '@/network/devices/linux/journal/JournalRecord';
import { LinuxServer } from '@/network/devices/LinuxServer';

const START_USEC = Date.UTC(2026, 0, 1, 8, 0, 0) * 1000;
const BOOTS = ['a', 'b', 'c'].map((letter) => letter.repeat(32));
const bytes = (value: string) => new TextEncoder().encode(value);

const records: JournalRecord[] = Array.from({ length: 9 }, (_, i) => ({
  fields: [['MESSAGE', bytes(`event ${i + 1}`)], ['SYSLOG_IDENTIFIER', bytes(i % 2 === 0 ? 'even' : 'odd')], ['PRIORITY', bytes('6')], ['_HOSTNAME', bytes('vm')], ['_BOOT_ID', bytes(BOOTS[Math.floor(i / 3)])]] as const,
  realtimeUsec: START_USEC + i * 60_000_000, monotonicUsec: i * 1_000_000, seqnum: i + 1, seqnumId: 'd'.repeat(32), bootId: BOOTS[Math.floor(i / 3)], xorHash: '1',
}));

function host(overrides: Partial<JournalctlHost> = {}): JournalctlHost {
  return {
    files: () => [], varlink: () => ({ connectErrno: 'ECONNREFUSED' }), vacuum: () => [], flushed: () => true, newId128: () => '0'.repeat(32), records: () => records,
    journalDirectory: () => '/var/log/journal', hasJournalFiles: () => true, nowUsec: () => START_USEC + 3_600_000_000, zoneName: () => 'UTC', uid: () => 0,
    canReadJournal: () => true, currentBootId: () => BOOTS[2], columns: () => 80, hasPersistentStorage: () => true, statPath: () => ({ errno: 'ENOENT' }),
    readFile: () => null, writeFile: () => null, catalog: () => null, locale: () => ({ messages: 'C', utf8: false }), updateCatalog: () => null, diskUsageBytes: () => 0,
    ...overrides,
  };
}

const run = (args: string[], overrides?: Partial<JournalctlHost>) => runJournalctl(host(overrides), args);
const events = (...args: string[]) => run(['-q', '-o', 'cat', ...args]).stdout.trim().split('\n').filter((line) => line !== '').map((line) => Number(line.replace('event ', '')));

describe('command line', () => {
  it('selects by identifier (witness)', () => {
    expect(run(['-q', '-t', 'odd', '-n', '1']).stdout).toBe('Jan 01 08:07:00 vm odd: event 8\n');
  });

  it('--help has two headings, --version the package of the machine', () => {
    const help = run(['--help']).stdout;
    expect(help.split('\n').slice(0, 6)).toEqual([
      'journalctl [OPTIONS...] [MATCHES...]', '', 'Query the journal.', '', 'Options:', '     --system                Show the system journal']);
    expect(help.match(/^\w.*:$/gm)).toEqual(['Options:', 'Commands:']);
    expect(help).toContain('  -n --lines[=INTEGER]       Number of journal entries to show\n');
    expect(run(['--version'], { packageVersion: '249.11-0ubuntu3' }).stdout.split('\n')[0]).toBe('systemd 249 (249.11-0ubuntu3)');
  });

  it('refuses the options and the output mode 249 does not have', () => {
    expect(run(['--truncate-newline'])).toMatchObject({ stderr: "journalctl: unrecognized option '--truncate-newline'\n", exitCode: 1 });
    expect(run(['--image-policy=root'])).toMatchObject({ stderr: "journalctl: unrecognized option '--image-policy=root'\n", exitCode: 1 });
    expect(run(['-o', 'short-delta']).stderr).toBe("Unknown output format 'short-delta'.\n");
    expect(run(['-n', 'x']).stderr).toBe("Failed to add match 'x': Invalid argument\n");
    expect(run(['--lines=x']).stderr).toBe("Failed to parse lines 'x'\n");
    expect(run(['-r', '-f']).stderr).toBe('Please specify either --reverse= or --follow=, not both.\n');
  });

  it('-n +3 is the number 3, not the oldest three', () => {
    expect(events('-n', '+3')).toEqual([7, 8, 9]);
  });
});

describe('boots', () => {
  it('--list-boots prints lines without a heading, whatever -o says', () => {
    const lines = run(['--list-boots', '-o', 'json']).stdout.split('\n');
    expect(lines[0]).toBe(`-2 ${BOOTS[0]} Thu 2026-01-01 08:00:00 UTC—Thu 2026-01-01 08:02:00 UTC`);
    expect(lines[2]).toMatch(/^ 0 c{32} /);
    expect(run(['--list-boots'], { zoneName: () => 'Europe/Paris' }).stdout).toContain(' 09:00:00 CET—');
    expect(run(['--list-boots', '--utc'], { zoneName: () => 'Europe/Paris' }).stdout).toContain(' 08:00:00 UTC—');
  });

  it('a boot that is not there is told in the words of 249, and an offset counts from the boot named', () => {
    expect(run(['-b', '-9'])).toMatchObject({ stderr: 'Data from the specified boot (-9) is not available: No such boot ID in journal\n', exitCode: 1 });
    expect(run(['-b', 'f'.repeat(32)]).stderr).toBe(`Data from the specified boot (${'f'.repeat(32)}) is not available: No such boot ID in journal\n`);
    expect(events('-b', `${BOOTS[0]}+1`)).toEqual([4, 5, 6]);
  });

  it('-e and -f do not limit to the current boot', () => {
    expect(events('-e')).toHaveLength(9);
    expect(events('-f', '--no-tail')).toHaveLength(9);
  });
});

describe('where reading starts', () => {
  it('--since wins over -n, which then counts from there; -n wins over --until', () => {
    expect(events('--since', '2026-01-01 08:02:00', '-n', '2')).toEqual([3, 4]);
    expect(events('--until', '2026-01-01 08:02:00', '-n', '2')).toEqual([]);
    expect(events('--until', '2026-01-01 08:02:00', '-r', '-n', '2')).toEqual([3, 2]);
  });

  it('-g with -n reads forward from the last lines', () => {
    expect(events('-g', 'event', '-n', '3')).toEqual([7, 8, 9]);
  });

  it('--cursor starts at the entry, --after-cursor at the next', () => {
    expect(events('--cursor', cursorOf(records[6]))).toEqual([7, 8, 9]);
    expect(events('--after-cursor', cursorOf(records[6]))).toEqual([8, 9]);
    expect(events('--after-cursor', cursorOf(records[8]))).toEqual([]);
  });
});

describe('output', () => {
  it('short-iso writes the offset without a colon, export and json have no sequence number', () => {
    expect(run(['-q', '-n', '1', '-o', 'short-iso']).stdout).toBe('2026-01-01T08:08:00+0000 vm even: event 9\n');
    expect(run(['-q', '-n', '1', '-o', 'export']).stdout).not.toContain('__SEQNUM');
    expect(Object.keys(JSON.parse(run(['-q', '-n', '1', '-o', 'json']).stdout)).slice(0, 4)).toEqual(['__CURSOR', '__REALTIME_TIMESTAMP', '__MONOTONIC_TIMESTAMP', '_BOOT_ID']);
  });

  it('--machine asks machined, which the image does not have, and needs root', () => {
    expect(run(['-M', 'web'], { uid: () => 1000 }).stderr).toBe('Using the --machine= switch requires root privileges.\n');
    expect(run(['-M', 'web']).stderr).toBe('Failed to open root directory: The name org.freedesktop.machine1 was not provided by any .service files\n');
  });
});

describe('on a machine', () => {
  it('journalctl, dpkg and systemctl name one version, and no record carries _RUNTIME_SCOPE', async () => {
    const server = new LinuxServer('linux-server', 'SRV');
    const type = (line: string) => server.executeCommand(line);
    expect(await type('journalctl --version')).toBe(await type('systemctl --version'));
    expect(await type('journalctl -o verbose -n 50 --no-pager')).not.toContain('_RUNTIME_SCOPE');
  });
});
