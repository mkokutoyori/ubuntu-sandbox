/**
 * Probe — journald.conf of systemd 249 (Ubuntu 22.04). The daemon reads /etc/systemd/journald.conf, then the drop-ins of
 * journald.conf.d in /etc, /run, /usr/local/lib and /usr/lib: files are merged by NAME, sorted by name, and a file of
 * /etc masks the file of the same name below it. Ubuntu 22.04 compiles
 * ForwardToSyslog=yes in (debian/Re-enable-journal-forwarding-to-syslog.patch), which hands every journal entry to rsyslog. The settings are read when the daemon starts, so
 * `systemctl restart systemd-journald` applies them. What is evaluated here: ForwardToSyslog and MaxLevelSyslog (what
 * rsyslog receives), MaxLevelStore and Storage=none (what the journal keeps), LineMax and the diagnostics of the parser,
 * worded as in the binaries of the machine (libsystemd-shared 255 and systemd-journald).
 * The parser is a port of config_parse and config_parse_config_file of systemd 255 (src/shared/conf-parser.c, journald-server.c),
 * checked against their source: a comment starts the line, a backslash continues it, [X-...] and X-... are extensions, an
 * empty value is not a reset (it is an error for an enumeration, a boolean, a size or a time; LineMax, Audit, Compress and
 * TTYPath alone give it a meaning), sizes follow parse_size, the kernel command line is read after the files, and a rate
 * limit with only one of interval and burst at zero is switched off entirely.
 * Measured in two steps. Against the commit that introduced journald.conf (git stash of src/network): 7 of the first 12 cases fell
 * - the file was never read, so ForwardToSyslog=no, MaxLevelSyslog, MaxLevelStore and Storage=none changed nothing, the Ubuntu files
 * were not shipped and no diagnostic was printed; the 5 that passed either way were WITNESSES (the default configuration forwards
 * to rsyslog, the two cases where the daemon must NOT have applied the setting - a drop-in that sorts before syslog.conf, a file
 * written but not yet read - which only mean something next to the case that shows the same setting applied by name order and by
 * a restart, and two parser cases on a fake source). Against the previous parser, which was written from memory, 8 of the 17 cases
 * fall: the five parser cases and the defaults case added with the port, the message of a boolean, and the kernel command line.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { MACAddress, resetCounters } from '@/network/core/types';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { readJournaldConfig } from '@/network/devices/linux/journal/JournaldConfig';
import { defaultJournaldSettings } from '@/network/devices/linux/journal/JournaldServer';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  EquipmentRegistry.resetInstance();
  Logger.clear();
});

function machine(): LinuxServer {
  const host = new LinuxServer('linux-server', 'host1', 0, 0);
  host.powerOn();
  return host;
}

async function configure(host: LinuxServer, name: string, body: string): Promise<void> {
  await host.executeCommand('mkdir -p /etc/systemd/journald.conf.d');
  await host.executeCommand(`printf '[Journal]\\n${body}\\n' > /etc/systemd/journald.conf.d/${name}`);
  await host.executeCommand('systemctl restart systemd-journald');
}

const send = (host: LinuxServer, level: string, text: string): Promise<string> => host.executeCommand(`logger -p user.${level} -t probe ${text}`);
const syslogFile = (host: LinuxServer): Promise<string> => host.executeCommand('cat /var/log/syslog');
const journal = (host: LinuxServer): Promise<string> => host.executeCommand('journalctl --no-pager -t probe 2>&1');

function source(files: Record<string, string>) {
  return {
    readFile: (path: string): string | null => files[path] ?? null,
    listDirectory: (path: string): Array<{ name: string }> | null => {
      const prefix = `${path}/`;
      const names = Object.keys(files).filter((file) => file.startsWith(prefix) && !file.slice(prefix.length).includes('/'));
      return names.length === 0 ? null : names.map((file) => ({ name: file.slice(prefix.length) }));
    },
  };
}

describe('the files Ubuntu ships', () => {
  it('journald.conf is the commented file of the package, and no drop-in is shipped', async () => {
    const host = machine();
    expect(await host.executeCommand('grep -c "^#" /etc/systemd/journald.conf')).not.toBe('0');
    expect(await host.executeCommand('cat /etc/systemd/journald.conf')).toContain('#ForwardToSyslog=yes');
    expect(await host.executeCommand('ls /usr/lib/systemd/journald.conf.d')).toContain('No such file or directory');
  }, 60_000);

  it('witness: by default what is logged reaches rsyslog', async () => {
    const host = machine();
    await send(host, 'info', 'reaches-rsyslog');
    expect(await syslogFile(host)).toContain('probe: reaches-rsyslog');
  }, 60_000);
});

describe('what rsyslog receives', () => {
  it('ForwardToSyslog=no in a drop-in stops the hand-over once the daemon restarts', async () => {
    const host = machine();
    await configure(host, 'zz-no-forward.conf', 'ForwardToSyslog=no');
    await send(host, 'info', 'not-handed-over');
    expect(await syslogFile(host)).not.toContain('not-handed-over');
    expect(await journal(host)).toContain('not-handed-over');
  }, 60_000);

  it('a drop-in that sorts BEFORE another loses to it: files are merged by name', async () => {
    const host = machine();
    await configure(host, 'syslog.conf', 'ForwardToSyslog=yes');
    await configure(host, '50-no-forward.conf', 'ForwardToSyslog=no');
    await send(host, 'info', 'still-handed-over');
    expect(await syslogFile(host)).toContain('still-handed-over');
  }, 60_000);

  it('a file of /etc masks the one of /usr/lib that has the same name', async () => {
    const host = machine();
    await host.executeCommand("mkdir -p /usr/lib/systemd/journald.conf.d; printf '[Journal]\\nForwardToSyslog=yes\\n' > /usr/lib/systemd/journald.conf.d/syslog.conf");
    await configure(host, 'syslog.conf', 'ForwardToSyslog=no');
    await send(host, 'info', 'masked-drop-in');
    expect(await syslogFile(host)).not.toContain('masked-drop-in');
  }, 60_000);

  it('the settings are read when the daemon starts, not before', async () => {
    const host = machine();
    await host.executeCommand('mkdir -p /etc/systemd/journald.conf.d');
    await host.executeCommand("printf '[Journal]\\nForwardToSyslog=no\\n' > /etc/systemd/journald.conf.d/zz-late.conf");
    await send(host, 'info', 'before-restart');
    expect(await syslogFile(host)).toContain('before-restart');
  }, 60_000);

  it('MaxLevelSyslog keeps the less urgent messages away from rsyslog but not from the journal', async () => {
    const host = machine();
    await configure(host, 'zz-level.conf', 'MaxLevelSyslog=warning');
    await send(host, 'info', 'too-chatty');
    await send(host, 'err', 'urgent-enough');
    const syslog = await syslogFile(host);
    expect(syslog).not.toContain('too-chatty');
    expect(syslog).toContain('urgent-enough');
    expect(await journal(host)).toContain('too-chatty');
  }, 60_000);
});

describe('what the journal keeps', () => {
  it('MaxLevelStore drops the less urgent messages from the journal', async () => {
    const host = machine();
    await configure(host, 'zz-store.conf', 'MaxLevelStore=warning');
    await send(host, 'info', 'not-stored');
    await send(host, 'err', 'stored');
    const entries = await journal(host);
    expect(entries).not.toContain('not-stored');
    expect(entries).toContain('stored');
  }, 60_000);

  it('Storage=none keeps nothing while rsyslog still receives the messages', async () => {
    const host = machine();
    await configure(host, 'zz-none.conf', 'Storage=none');
    await send(host, 'info', 'kept-nowhere');
    expect(await journal(host)).not.toContain('kept-nowhere');
    expect(await syslogFile(host)).toContain('kept-nowhere');
  }, 60_000);
});

describe('the parser', () => {
  it('names the file and the line of what it ignores, in the words of systemd', async () => {
    const host = machine();
    await host.executeCommand('mkdir -p /etc/systemd/journald.conf.d');
    await host.executeCommand("printf '[Journal]\\nBogus=1\\nMaxLevelStore=loud\\nForwardToWall=maybe\\n[Elsewhere]\\nX=1\\n' > /etc/systemd/journald.conf.d/zz-bad.conf");
    await host.executeCommand('systemctl restart systemd-journald');
    const lines = await host.executeCommand('journalctl --no-pager -t systemd-journald 2>&1');
    expect(lines).toContain("/etc/systemd/journald.conf.d/zz-bad.conf:2: Unknown key name 'Bogus' in section 'Journal', ignoring.");
    expect(lines).toContain('/etc/systemd/journald.conf.d/zz-bad.conf:3: Failed to parse log level, ignoring: loud');
    expect(lines).toContain('/etc/systemd/journald.conf.d/zz-bad.conf:4: Failed to parse boolean value, ignoring: maybe');
    expect(lines).toContain("/etc/systemd/journald.conf.d/zz-bad.conf:5: Unknown section 'Elsewhere'. Ignoring.");
  }, 60_000);

  it('the defaults are the compile-time defaults of the manual when nothing is configured', () => {
    const readout = readJournaldConfig(source({}));
    expect(readout.settings).toEqual(defaultJournaldSettings());
    expect(readout.diagnostics).toEqual([]);
  });

  const read = (files: Record<string, string>, cmdline = ''): ReturnType<typeof readJournaldConfig> =>
    readJournaldConfig(source({ '/etc/systemd/journald.conf': '', ...files }), cmdline);
  const messages = (readout: ReturnType<typeof readJournaldConfig>): string[] => readout.diagnostics.map((entry) => entry.message);

  it('a line that continues with a backslash joins the next one, and a comment must start the line', () => {
    const joined = read({ '/etc/systemd/journald.conf': '[Journal]\nMaxLevelStore=\\\nerr\n' });
    expect(joined.settings.maxLevelStore).toBe(3);
    const trailing = read({ '/etc/systemd/journald.conf': '[Journal]\nMaxLevelStore=err # not a comment\n' });
    expect(trailing.settings.maxLevelStore).toBe(7);
    expect(messages(trailing)).toEqual(['/etc/systemd/journald.conf:2: Failed to parse log level, ignoring: err # not a comment']);
  });

  it('X- keys and sections are extensions and stay silent, the other mistakes of the file are named', () => {
    const readout = read({ '/etc/systemd/journald.conf': '[Journal\n[X-Mine]\nA=1\n[Journal]\nX-Key=1\n=1\nNoEquals\n[Other]\nB=1\n' });
    expect(readout.diagnostics.map((entry) => [entry.priority, entry.message])).toEqual([
      [3, "/etc/systemd/journald.conf:1: Invalid section header '[Journal'"],
      [4, "/etc/systemd/journald.conf:6: Missing key name before '=', ignoring line."],
      [4, "/etc/systemd/journald.conf:7: Missing '=', ignoring line."],
      [4, "/etc/systemd/journald.conf:8: Unknown section 'Other'. Ignoring."],
    ]);
  });

  it('sizes are read as parse_size does, in decreasing order of suffix, and an empty value is not a default', () => {
    const readout = read({ '/etc/systemd/journald.conf': '[Journal]\nSystemMaxUse=1.5G\nRuntimeMaxUse=10M5K\nSystemKeepFree=5K10M\nLineMax=\nStorage=\n' });
    expect(readout.settings.systemMetrics.maxUse).toBe(1610612736);
    expect(readout.settings.runtimeMetrics.maxUse).toBe(10 * 1024 * 1024 + 5 * 1024);
    expect(readout.settings.systemMetrics.keepFree).toBeNull();
    expect(readout.settings.lineMax).toBe(48 * 1024);
    expect(messages(readout)).toEqual([
      '/etc/systemd/journald.conf:4: Failed to parse size value, ignoring: 5K10M',
      '/etc/systemd/journald.conf:6: Failed to parse storage setting, ignoring: ',
    ]);
  });

  it('LineMax below 79 is clamped with a warning, Compress takes a boolean or a size, Audit takes an empty value', () => {
    const readout = read({ '/etc/systemd/journald.conf': '[Journal]\nLineMax=10\nCompress=512\nAudit=\n' });
    expect(readout.settings.lineMax).toBe(79);
    expect(readout.settings.compress).toEqual({ enabled: true, thresholdBytes: 512 });
    expect(readout.settings.setAudit).toBeNull();
    expect(messages(readout)).toEqual(['/etc/systemd/journald.conf:2: LineMax= too small, clamping to 79: 10']);
    expect(read({ '/etc/systemd/journald.conf': '[Journal]\nCompress=0\n' }).settings.compress.enabled).toBe(false);
  });

  it('a rate limit with only one of interval and burst at zero is switched off entirely', () => {
    const readout = read({ '/etc/systemd/journald.conf': '[Journal]\nRateLimitIntervalSec=0\n' });
    expect([readout.settings.rateLimitIntervalUsec, readout.settings.rateLimitBurst]).toEqual([0, 0]);
    expect(read({ '/etc/systemd/journald.conf': '[Journal]\nRateLimitIntervalSec=1min\n' }).settings.rateLimitIntervalUsec).toBe(60_000_000);
  });

  it('the kernel command line sets the forwarding switches and the levels, and complains in the words of journald', () => {
    const readout = read({}, 'BOOT_IMAGE=/vmlinuz root=/dev/sda1 systemd.journald.forward_to_syslog=1 systemd.journald.max_level_console=err systemd.journald.max_level_wall=loud systemd.journald.bogus=1');
    expect(readout.settings.forwardToSyslog).toBe(true);
    expect(readout.settings.maxLevelConsole).toBe(3);
    expect(messages(readout)).toEqual([
      'Failed to parse max level wall value "loud". Ignoring.',
      'Unknown journald kernel command line option "systemd.journald.bogus". Ignoring.',
    ]);
  });
});
