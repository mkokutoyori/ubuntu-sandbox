/**
 * Probe — `systemctl status` ported from systemd 249.11 (`systemctl-show.c`
 * print_status_info, `logs-show.c` show_journal_by_unit, `unit.c`
 * unit_notify timestamps, `load-fragment.c` config_parse_documentation,
 * `web-util.c` documentation_url_is_valid, `install.c`
 * unit_file_dump_changes, `path-lookup.c` lookup order), and the identity
 * of the systemd jammy ships, read from the binary package
 * systemd_249.11-0ubuntu3_amd64.deb: `systemd 249 (249.11-0ubuntu3)` and
 * its feature line, units installed under /lib/systemd/system, which
 * SYSTEM_DATA_UNIT_DIR (/lib/systemd/system, rootprefix "/") puts before
 * /usr/lib/systemd/system.
 *
 * Measured before the fix (git stash): 10 of 11 cases fail.
 *   - the Active: line printed `since Thu, 17 Dec 2026 21:41:15 GMT` (a JS
 *     toUTCString) with no relative age; inactive and failed units had no
 *     `since` at all;
 *   - Loaded: named /usr/lib/systemd/system, the enable arrow too;
 *   - Documentation= was not parsed, so no `Docs:` line;
 *   - no journal tail;
 *   - `systemctl enable` on an enabled unit still printed a Created symlink;
 *   - a static unit announced a vendor preset;
 *   - the feature line was an invented five-word subset, and networkctl
 *     printed only the first line of version().
 * Passing either way: the witness, a unit never started, which is
 * `inactive (dead)` with no since and no journal on both sides.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { stripAnsi } from '@/terminal/core/OutputFormatter';
import { EventBus } from '@/events/EventBus';
import type { VirtualTimeScheduler } from '@/events/Scheduler';
import { installVirtualClock } from '@/__tests__/support/ntpTime';
import { LinuxCommandExecutor } from '@/network/devices/linux/LinuxCommandExecutor';
import { LinuxServer } from '@/network/devices/LinuxServer';

const JAMMY_FEATURES = '+PAM +AUDIT +SELINUX +APPARMOR +IMA +SMACK +SECCOMP +GCRYPT +GNUTLS -OPENSSL +ACL +BLKID +CURL +ELFUTILS -FIDO2 +IDN2 -IDN +IPTC +KMOD +LIBCRYPTSETUP -LIBFDISK +PCRE2 -PWQUALITY -P11KIT -QRENCODE +BZIP2 +LZ4 +XZ +ZLIB +ZSTD -XKBCOMMON +UTMP +SYSVINIT default-hierarchy=unified';
const STAMP = /since (Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} UTC/;

let clock: VirtualTimeScheduler;
let exec: LinuxCommandExecutor;

function status(unit: string): string {
  return stripAnsi(exec.execute(`systemctl status ${unit}`));
}

function writeUnit(name: string, unitLines: string[]): void {
  exec.vfs.writeFile(`/etc/systemd/system/${name}.service`, [
    '[Unit]', ...unitLines, '', '[Service]', 'Type=simple', 'ExecStart=/usr/sbin/cron -f', '', '[Install]', 'WantedBy=multi-user.target', '',
  ].join('\n'), 0, 0, 0o022);
  exec.execute('systemctl daemon-reload');
}

beforeEach(() => {
  clock = installVirtualClock();
  exec = new LinuxCommandExecutor(true);
  exec.attachEventBus(new EventBus(), 'probe-status');
});

describe('systemctl status — systemd 249 print_status_info', () => {
  it('prints the Active: date in the pretty style and its relative age', async () => {
    exec.execute('systemctl restart ssh');
    await clock.advance(65_000);
    expect(status('ssh')).toMatch(new RegExp(`Active: active \\(running\\) ${STAMP.source}; 1min 5s ago\\n`));
  });

  it('dates an inactive unit by its inactive-enter timestamp', async () => {
    exec.execute('systemctl stop cron');
    await clock.advance(3_000);
    expect(status('cron')).toMatch(new RegExp(`Active: inactive \\(dead\\) ${STAMP.source}; 3s ago\\n`));
  });

  it('names the fragment found first on the jammy search path', () => {
    expect(status('ssh')).toContain('Loaded: loaded (/lib/systemd/system/ssh.service; enabled; vendor preset: enabled)');
  });

  it('prints one Docs: line per valid Documentation= URL and drops the invalid one', () => {
    writeUnit('docsprobe', ['Description=Docs probe', 'Documentation=man:docsprobe(8) https://example.org/doc', 'Documentation=bogus:url']);
    const out = status('docsprobe');
    expect(out).toMatch(/\n       Docs: man:docsprobe\(8\)\n             https:\/\/example\.org\/doc$/);
    expect(out).not.toContain('bogus:url');
  });

  it('shows the unit journal since its last inactive exit, after a blank line', () => {
    exec.execute('systemctl restart cron');
    const out = status('cron');
    const tail = out.slice(out.indexOf('\n\n') + 2).split('\n');
    expect(out).toContain('\n\n');
    expect(tail).toHaveLength(1);
    expect(out).not.toContain('Stopping Regular background program processing daemon...');
    expect(tail[tail.length - 1]).toMatch(/systemd\[1\]: Started Regular background program processing daemon\.$/);
  });

  it('witness: a unit never started has neither since nor journal', () => {
    writeUnit('neverstarted', ['Description=Never started']);
    const out = status('neverstarted');
    expect(out).toMatch(/Active: inactive \(dead\)$/m);
    expect(out).not.toContain('since');
    expect(out).not.toContain('\n\n');
  });

  it('hides the vendor preset of a static unit', () => {
    expect(status('multi-user.target')).toContain('Loaded: loaded (/lib/systemd/system/multi-user.target; static)');
  });
});

describe('systemctl enable/disable — install.c unit_file_dump_changes', () => {
  it('prints no link for a unit already enabled', () => {
    expect(exec.execute('systemctl enable cron')).toBe('Synchronizing state of cron.service with SysV service script with /lib/systemd/systemd-sysv-install.\nExecuting: /lib/systemd/systemd-sysv-install enable cron');
  });

  it('prints the link it removes and the link it creates, to the real fragment', () => {
    expect(exec.execute('systemctl disable cron')).toBe('Synchronizing state of cron.service with SysV service script with /lib/systemd/systemd-sysv-install.\nExecuting: /lib/systemd/systemd-sysv-install disable cron\nRemoved /etc/systemd/system/multi-user.target.wants/cron.service.');
    expect(exec.execute('systemctl enable cron')).toBe('Synchronizing state of cron.service with SysV service script with /lib/systemd/systemd-sysv-install.\nExecuting: /lib/systemd/systemd-sysv-install enable cron\nCreated symlink /etc/systemd/system/multi-user.target.wants/cron.service → /lib/systemd/system/cron.service.');
    expect(exec.execute('systemctl is-enabled cron').trim()).toBe('enabled');
  });
});

describe('the systemd of jammy, read from its binary', () => {
  it('systemctl --version prints version() of build.c with the jammy features', () => {
    expect(exec.execute('systemctl --version')).toBe(`systemd 249 (249.11-0ubuntu3)\n${JAMMY_FEATURES}`);
  });

  it('networkctl and resolvectl --version print the same two lines', async () => {
    const server = new LinuxServer('linux-server', 'SRV-PROBE');
    expect(await server.executeCommand('networkctl --version')).toBe(`systemd 249 (249.11-0ubuntu3)\n${JAMMY_FEATURES}`);
    expect(await server.executeCommand('resolvectl --version')).toBe(`systemd 249 (249.11-0ubuntu3)\n${JAMMY_FEATURES}`);
  });
});
