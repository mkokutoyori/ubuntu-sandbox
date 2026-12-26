/*
 * `journalctl --file`, `-D` and `--root` open the journal files found at that place, whatever machine or moment they come from.
 * Measured before: `--file` and `--root` answered "Failed to open files|journal: No such file or directory" for a file that exists, and `-D /var` read
 * the live journal. Ported from systemd v249: journalctl.c, src/libsystemd/sd-journal/sd-journal.c (add_any_file, add_directory, add_search_paths,
 * file_type_wanted), journal-file.c (journal_file_verify_header, journal_file_compare_locations), src/shared/journal-util.c (the warnings).
 * Discriminated on the parent commit: 7 of the 9 cases fall. Pass either way: the WITNESS (the live journal has both entries) and the
 * missing path, which was the only answer known.
 */
import { beforeEach, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = async (command: string): Promise<string> => String(await server.executeCommand(command)).replace(/\n$/, '');
const show = '-t probe -o cat';

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'SRV');
  await run('logger -t probe before');
  await run('mkdir -p /tmp/copy /tmp/empty');
  await run('cp /var/log/journal/*/system.journal /tmp/copy/system.journal');
  await run('logger -t probe after');
});

it('WITNESS: the live journal has the entry written after the copy', async () => {
  expect(await run(`journalctl ${show}`)).toBe('before\nafter');
});

it('--file shows what the copied file holds, and takes a pattern', async () => {
  expect(await run(`journalctl --file /tmp/copy/system.journal ${show}`)).toBe('before');
  expect(await run(`journalctl --file '/tmp/copy/*.journal' ${show}`)).toBe('before');
});

it('two copies of the same entries are shown once', async () => {
  await run('cp /var/log/journal/*/system.journal /tmp/copy/system@later.journal');
  expect(await run(`journalctl -D /tmp/copy ${show}`)).toBe('before\nafter');
});

it('-D reads the directory and not the live journal', async () => {
  expect(await run(`journalctl -D /tmp/copy ${show}`)).toBe('before');
  expect(await run('journalctl -D /var')).toBe('No journal files were found.\n-- No entries --');
  expect(await run('journalctl -D /tmp/copy --header | head -1')).toBe('File path: /tmp/copy/system.journal');
});

it('--system and --user choose the files by their name', async () => {
  await run('mv /tmp/copy/system.journal /tmp/copy/user-1000.journal');
  expect(await run('journalctl -D /tmp/copy --system')).toContain('No journal files were found.');
  expect(await run(`journalctl -D /tmp/copy ${show}`)).toBe('before');
});

it('--root finds the journal of another system', async () => {
  await run('mkdir -p /mnt/other/var/log && cp -r /var/log/journal /mnt/other/var/log/journal');
  await run('logger -t probe later');
  expect(await run(`journalctl --root /mnt/other ${show}`)).toBe('before\nafter');
});

it('a file that is no journal is refused by --file and skipped with a warning by -D', async () => {
  expect(await run('journalctl --file /etc/passwd')).toBe('Failed to open files: Bad message');
  expect(await run('journalctl --file /tmp/copy')).toBe('Failed to open files: Is a directory');
  await run('echo garbage > /tmp/copy/user-1000.journal');
  expect(await run(`journalctl -D /tmp/copy ${show}`)).toBe('Journal file /tmp/copy/user-1000.journal is truncated, ignoring file.\nbefore');
});

it('a missing path is said missing', async () => {
  expect(await run('journalctl --file /nope')).toBe('Failed to open files: No such file or directory');
  expect(await run('journalctl -D /nope')).toBe('Failed to open /nope: No such file or directory');
});

it('--vacuum-files deletes the archived files of that directory only', async () => {
  await run('journalctl --rotate');
  await run('mkdir -p /tmp/archive && cp /var/log/journal/*/* /tmp/archive/');
  const live = await run('ls /var/log/journal/*/');
  expect(await run('journalctl -D /tmp/archive --vacuum-files=1')).toContain('of archived journals from /tmp/archive.');
  expect(await run('ls /tmp/archive')).toBe('system.journal');
  expect(await run('ls /var/log/journal/*/')).toBe(live);
});
