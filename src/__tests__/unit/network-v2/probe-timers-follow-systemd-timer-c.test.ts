/**
 * Probe: a timer unit follows src/core/timer.c of systemd 249, `systemctl list-timers` and `list-sockets`
 * follow src/systemctl/systemctl-list-units.c, `systemd-analyze calendar|timestamp|timespan` follows
 * src/analyze/analyze.c (tag v249, the version the machine announces).
 *
 * Measured before the change: OnUnitInactiveSec= and OnStartupSec= never elapsed, RandomizedDelaySec=,
 * Persistent= and RemainAfterElapse= were ignored, a timer without any value started, a timer whose
 * service does not exist started too, RestartSec=100ms waited 100 seconds, `list-timers` had no real
 * LEFT/PASSED columns, `systemd-analyze timestamp` did not exist.
 *
 * Discriminated on the parent tree: 20 of the 21 cases fall. The one that passes either way is the witness « without Persistent= a
 * missed date is not caught up » (the old scheduler never caught anything up).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';

let server: LinuxServer;
const run = (command: string): Promise<string> => server.executeCommand(command);
const plain = async (command: string): Promise<string> => (await run(command)).replace(/\x1b\[[0-9;]*m/g, '');

async function write(name: string, body: string): Promise<void> {
  await run(`printf '${body.replace(/\n/g, '\\n')}\\n' > /etc/systemd/system/${name}`);
}

async function withJob(timer: string): Promise<void> {
  await write('job.service', '[Service]\nType=oneshot\nExecStart=/bin/echo hop');
  await write('job.timer', `[Timer]\n${timer}\nAccuracySec=1s`);
  await run('systemctl daemon-reload');
}

const starts = async (): Promise<number> => (await plain('journalctl -u job.service --no-pager')).split('\n').filter((line) => line.includes('Finished job.service')).length;

beforeEach(() => {
  EquipmentRegistry.resetInstance();
  server = new LinuxServer('linux-server', 'srv', 0, 0);
  server.powerOn();
});

describe('the bases of a monotonic timer', () => {
  it('OnActiveSec= elapses once', async () => {
    await withJob('OnActiveSec=30s');
    await run('systemctl start job.timer');
    await run('sleep 25');
    expect(await starts()).toBe(0);
    await run('sleep 10');
    expect(await starts()).toBe(1);
    await run('sleep 300');
    expect(await starts()).toBe(1);
  });

  it('OnUnitInactiveSec= counts from the moment the service stopped', async () => {
    await withJob('OnActiveSec=10s\nOnUnitInactiveSec=2min');
    await run('systemctl start job.timer');
    await run('sleep 12');
    expect(await starts()).toBe(1);
    await run('sleep 100');
    expect(await starts()).toBe(1);
    await run('sleep 25');
    expect(await starts()).toBe(2);
  });

  it('OnStartupSec= counts from the start of the manager', async () => {
    await withJob('OnStartupSec=5min');
    await run('systemctl start job.timer');
    await run('sleep 200');
    expect(await starts()).toBe(0);
    await run('sleep 110');
    expect(await starts()).toBe(1);
  });

  it('an elapsed timer stays active (elapsed), and stops with RemainAfterElapse=no', async () => {
    await withJob('OnActiveSec=5s');
    await run('systemctl start job.timer');
    await run('sleep 7');
    expect(await plain('systemctl status job.timer')).toContain('Active: active (elapsed)');
    await withJob('OnActiveSec=5s\nRemainAfterElapse=no');
    await run('systemctl restart job.timer');
    await run('sleep 7');
    expect(await run('systemctl is-active job.timer')).toBe('inactive');
  });

  it('an empty OnActiveSec= clears every value written before it', async () => {
    await withJob('OnActiveSec=5s\nOnCalendar=daily\nOnActiveSec=\nOnActiveSec=1h');
    await run('systemctl start job.timer');
    const shown = await plain('systemctl show job.timer -p TimersMonotonic -p TimersCalendar');
    expect(shown).toContain('OnActiveUSec=1h');
    expect(shown).not.toContain('OnActiveUSec=5s');
    expect(shown).not.toContain('OnCalendar=');
  });
});

describe('the options of a timer', () => {
  it('Persistent=yes keeps a stamp file that carries the last trigger to the next start', async () => {
    await withJob('OnCalendar=daily\nPersistent=true');
    await run('mkdir -p /var/lib/systemd/timers');
    await run('touch -d "3 days ago" /var/lib/systemd/timers/stamp-job.timer');
    await run('systemctl start job.timer');
    await run('sleep 2');
    expect(await starts()).toBe(1);
    expect(await run('find /var/lib/systemd/timers -name stamp-job.timer -mmin -5')).toContain('stamp-job.timer');
  });

  it('without Persistent= a missed date is not caught up and no stamp is written', async () => {
    await withJob('OnCalendar=daily');
    await run('systemctl start job.timer');
    await run('sleep 2');
    expect(await starts()).toBe(0);
    expect(await run('ls /var/lib/systemd/timers')).not.toContain('stamp-job.timer');
  });

  it('RandomizedDelaySec= moves the elapse inside its window', async () => {
    await withJob('OnActiveSec=1h\nRandomizedDelaySec=1h');
    await run('systemctl start job.timer');
    const [, wait] = /next_elapse=([^}]+) }/.exec(await plain('systemctl show job.timer -p TimersMonotonic')) ?? [];
    const next = /NextElapseUSecMonotonic=(.+)/.exec(await plain('systemctl show job.timer -p NextElapseUSecMonotonic'))?.[1];
    expect(wait).toBeDefined();
    expect(next).toMatch(/^1h /);
    expect(next).not.toBe(wait);
  });
});

describe('what the manager refuses to start', () => {
  it('a timer without any value has a bad setting', async () => {
    await withJob('Unit=job.service');
    expect(await run('systemctl start job.timer')).toContain('Failed to start job.timer: Unit job.timer has a bad unit file setting.');
    expect(await plain('journalctl --no-pager')).toContain('systemd[1]: job.timer: Timer unit lacks value setting. Refusing.');
  });

  it('a timer whose service is not loaded', async () => {
    await write('orphan.timer', '[Timer]\nOnBootSec=1h');
    await run('systemctl daemon-reload');
    expect(await run('systemctl start orphan.timer')).toContain('Job for orphan.timer failed.');
    expect(await plain('journalctl --no-pager')).toContain('orphan.timer: Refusing to start, unit orphan.service to trigger not loaded.');
    expect(await run('systemctl is-active orphan.timer')).not.toBe('active');
  });

  it('a socket whose service is not loaded or already active', async () => {
    await write('door.socket', '[Socket]\nListenStream=7777');
    await run('systemctl daemon-reload');
    await run('systemctl start door.socket');
    expect(await plain('journalctl --no-pager')).toContain('door.socket: Socket service door.service not loaded, refusing.');
    await write('door.service', '[Service]\nExecStart=/bin/sleep infinity');
    await run('systemctl daemon-reload');
    await run('systemctl start door.service');
    await run('systemctl start door.socket');
    expect(await plain('journalctl --no-pager')).toContain('door.socket: Socket service door.service already active, refusing.');
  });
});

describe('RestartSec=', () => {
  it('reads a time span, not a number of seconds', async () => {
    await write('flap.service', '[Service]\nExecStart=/bin/false\nRestart=on-failure\nRestartSec=100ms\nStartLimitBurst=3');
    await run('systemctl daemon-reload');
    await run('systemctl start flap.service');
    await run('sleep 3');
    expect(await run('systemctl show flap.service -p NRestarts --value')).not.toBe('0');
  });
});

describe('systemctl list-timers', () => {
  it('prints LEFT and PASSED as relative times and sorts by the next elapse', async () => {
    await withJob('OnActiveSec=10s\nOnUnitActiveSec=2min');
    await run('systemctl start job.timer');
    await run('sleep 12');
    const [header, row] = (await plain('systemctl list-timers')).split('\n');
    expect(header).toMatch(/^NEXT +LEFT +LAST +PASSED +UNIT +ACTIVATES *$/);
    expect(row).toMatch(/^\w{3} \d{4}-\d\d-\d\d \d\d:\d\d:\d\d UTC 1min \d+s left +\w{3} \d{4}-\d\d-\d\d \d\d:\d\d:\d\d UTC \d+(\.\d+)?m?s (\d+ms )?ago +job\.timer +job\.service/);
  });

  it('a machine that has just booted has no last trigger', async () => {
    expect(await plain('systemctl list-timers fstrim.timer')).toMatch(/left +n\/a +n\/a +fstrim\.timer +fstrim\.service/);
  });

  it('a factory timer that fired waits for the next date', async () => {
    await run('sleep 90000');
    const row = (await plain('systemctl list-timers apt-daily.timer')).split('\n')[1];
    expect(row).toMatch(/ left +.* ago +apt-daily\.timer +apt-daily\.service/);
    expect(await plain('systemctl status apt-daily.timer')).toContain('active (waiting)');
  });

  it('--no-legend prints the rows alone, --all adds the inactive ones', async () => {
    await withJob('OnActiveSec=1h');
    expect(await plain('systemctl list-timers --no-legend')).not.toMatch(/NEXT|listed/);
    expect(await plain('systemctl list-timers')).not.toContain('job.timer');
    expect(await plain('systemctl list-timers --all')).toContain('job.timer');
  });
});

describe('systemctl list-sockets', () => {
  it('names the address systemd binds, with its type on request', async () => {
    await write('door.socket', '[Socket]\nListenStream=7777\nListenDatagram=127.0.0.1:7778');
    await write('door.service', '[Service]\nExecStart=/bin/sleep infinity');
    await run('systemctl daemon-reload');
    await run('systemctl start door.socket');
    const listed = await plain('systemctl list-sockets --show-types');
    expect(listed).toMatch(/^LISTEN +TYPE +UNIT +ACTIVATES *$/m);
    expect(listed).toMatch(/^\[::\]:7777 +Stream +door\.socket +door\.service/m);
    expect(listed).toMatch(/^127\.0\.0\.1:7778 +Datagram +door\.socket +door\.service/m);
  });
});

describe('systemd-analyze', () => {
  it('calendar counts the iterations asked', async () => {
    const analyzed = await run('systemd-analyze calendar "Mon *-*-* 03:00" --iterations=2 --base-time="2026-08-02 19:50:00 UTC"');
    expect(analyzed.split('\n').slice(0, 3)).toEqual(['  Original form: Mon *-*-* 03:00', 'Normalized form: Mon *-*-* 03:00:00', '    Next elapse: Mon 2026-08-03 03:00:00 UTC']);
    expect(analyzed).toContain('       Iter. #2: Mon 2026-08-10 03:00:00 UTC');
  });

  it('timestamp', async () => {
    expect((await run('systemd-analyze timestamp "2026-01-01 12:00"')).split('\n').slice(0, 3)).toEqual([
      '  Original form: 2026-01-01 12:00', 'Normalized form: Thu 2026-01-01 12:00:00 UTC', '   UNIX seconds: @1767268800']);
  });

  it('timespan, each argument apart', async () => {
    expect(await run('systemd-analyze timespan 90min 1d')).toBe('Original: 90min\n      μs: 5400000000\n   Human: 1h 30min\n\nOriginal: 1d\n      μs: 86400000000\n   Human: 1d');
  });

  it('an expression of another kind is hinted at', async () => {
    expect(await run('systemd-analyze calendar 5min')).toBe(
      "Failed to parse calendar specification '5min': Invalid argument\nHint: this expression is a valid timespan. Use 'systemd-analyze timespan \"5min\"' instead?");
  });
});
