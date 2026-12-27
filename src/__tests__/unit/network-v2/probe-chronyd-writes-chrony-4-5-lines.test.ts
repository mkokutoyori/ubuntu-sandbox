/**
 * Probe — chronyd writes the lines chrony 4.5 writes, and `chronyc makestep` is LCL_MakeStep.
 *
 * Authority: chrony 4.5 source (tag 4.5, download.tuxfamily.org/chrony/chrony-4.5.tar.gz):
 * main.c (`chronyd version %s starting (%s)`, `chronyd exiting`), logging.c (`Fatal error : %s`
 * at LOG_CRIT), util.c UTI_OpenFile (`Could not open %s : %s`), sources.c
 * (unselect_selected_source, `Selected source %s`, `Can't synchronise: ...`, `Reset all sources`),
 * reference.c (maybe_log_offset `System clock wrong by %.6f seconds` above `logchange`, default
 * 1.0; REF_Initialise `Frequency %.3f +/- %.3f ppm read from %s`; update_drift_file
 * `%20.6f %20.6f`; REF_SetUnsynchronised does not touch the frequency), local.c LCL_MakeStep
 * (steps only the remaining slew, logs `System clock was stepped by %.6f seconds`, succeeds
 * with no source), cmdmon.c handle_make_step / handle_reset_sources. The feature list is the
 * one of the Ubuntu noble package 4.5-1ubuntu4.2. The `Job for ... failed because the control
 * process exited with error code.` text is systemd's.
 *
 * Measured before the fix: the journal of chrony held no chronyd line at all; a source
 * reaching the clock wrote an invented `systemd-timesyncd: Synchronized to time server ...`
 * line on a machine that runs no timesyncd; `chronyc makestep` stepped the clock by the
 * whole measured offset of the best source, even one chronyd had not selected, where
 * chronyd only cancels the slew in progress; a missing chrony.conf printed an invented
 * `Cannot open configuration file ...` as the systemctl answer; `chronyc reset sources`
 * threw away the frequency estimate; `logchange` was not read.
 *
 * `git stash push -- src/network`: 9 of the 10 cases fail before the fix. The witness
 * (the client synchronises on the router) passes either way: it proves the lab is sound.
 *
 * leapsectz (reference.c REF_Initialise and get_tz_leap, sys_timex.c set_leap): two more cases, which fall on the parent commit;
 * the zone data was missing and the directive decided nothing.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import type { VirtualTimeScheduler } from '@/events/Scheduler';
import { installVirtualClock, converge } from '../../support/ntpTime';

let clock: VirtualTimeScheduler;
let serial = 0;

beforeEach(() => {
  clock = installVirtualClock();
  resetCounters();
  resetDeviceCounters();
});

const FEATURES = '+CMDMON +NTP +REFCLOCK +RTC +PRIVDROP +SCFILTER +SIGND +ASYNCDNS +NTS +SECHASH +IPV6 -DEBUG';

async function lab(extraConf = '') {
  const srv = new CiscoRouter(`S${++serial}`);
  const pc = new LinuxPC(`L${++serial}`);
  new Cable(`c${serial}`).connect(srv.getPort('GigabitEthernet0/0')!, pc.getPort('eth0')!);
  for (const c of ['enable', 'configure terminal', 'interface GigabitEthernet0/0',
    'ip address 10.0.3.1 255.255.255.0', 'no shutdown', 'exit', 'ntp master 2', 'end']) await srv.executeCommand(c);
  await pc.executeCommand('sudo ip addr add 10.0.3.2/24 dev eth0');
  await pc.executeCommand(
    `printf 'server 10.0.3.1 iburst\\nmakestep 1.0 3\\ndriftfile /var/lib/chrony/chrony.drift\\n${extraConf}' | sudo tee /etc/chrony/chrony.conf`);
  await pc.executeCommand('sudo systemctl restart chrony');
  converge(clock);
  const gap = () => Math.abs(pc.getSystemClockMs() - srv.getSystemClockMs());
  const journal = () => pc.executeCommand('journalctl -u chrony --no-pager');
  return { srv, pc, gap, journal };
}

function mainPid(status: string): string {
  return /Main PID: (\d+)/.exec(status)?.[1] ?? 'none';
}

describe('chronyd writes the lines of chrony 4.5', () => {
  it('[witness] the client selects the router and follows it', async () => {
    const { pc } = await lab();
    expect(await pc.executeCommand('chronyc sources')).toContain('^* 10.0.3.1');
  });

  it('[fails before] the start line carries the version, the features and the main PID', async () => {
    const { pc, journal } = await lab();
    const pid = mainPid(await pc.executeCommand('systemctl status chrony'));
    expect(await journal()).toContain(`chronyd[${pid}]: chronyd version 4.5 starting (${FEATURES})`);
  });

  it('[fails before] the selection of the source is written, and no timesyncd line is invented', async () => {
    const { pc, journal } = await lab();
    const pid = mainPid(await pc.executeCommand('systemctl status chrony'));
    expect(await journal()).toContain(`chronyd[${pid}]: Selected source 10.0.3.1`);
    expect(await pc.executeCommand('journalctl --no-pager -t systemd-timesyncd')).not.toContain('Synchronized');
  });

  it('[fails before] a server that jumps is reported, and the clock is said wrong at warning priority', async () => {
    const { srv, pc, journal } = await lab();
    srv._stepSystemClock(600_000);
    converge(clock, 330_000);
    expect(await journal()).toContain("Can't synchronise: no selectable sources");
    expect(await pc.executeCommand('journalctl -u chrony -p warning --no-pager'))
      .toContain('System clock wrong by 600.000000 seconds');
  });

  it('[fails before] `logchange` is read: above its threshold only', async () => {
    const { srv, journal } = await lab('logchange 1000\\n');
    srv._stepSystemClock(600_000);
    converge(clock, 330_000);
    const text = await journal();
    expect(text).toMatch(/Selected source 10\.0\.3\.1[\s\S]*Selected source 10\.0\.3\.1/);
    expect(text).not.toContain('System clock wrong by');
  });

  it('[fails before] makestep with no slew in progress succeeds and steps nothing', async () => {
    const { srv, pc, gap, journal } = await lab();
    srv._stepSystemClock(600_000);
    converge(clock, 130_000);
    expect(await pc.executeCommand('sudo chronyc makestep')).toBe('200 OK');
    expect(gap()).toBeGreaterThan(599_000);
    expect(await journal()).toContain('System clock was stepped by 0.000000 seconds');
  });

  it('[fails before] makestep steps the slew in progress, and says by how much', async () => {
    const { srv, pc, gap, journal } = await lab();
    srv._stepSystemClock(600_000);
    converge(clock, 330_000);
    const before = pc.getNtpAgent().getOutstandingSlewMs();
    expect(await pc.executeCommand('sudo chronyc makestep')).toBe('200 OK');
    expect(gap()).toBeLessThan(50);
    expect(await journal()).toContain(`System clock was stepped by ${(before / 1000).toFixed(6)} seconds`);
  });

  it('[fails before] stop writes the drift file and the exit line; start reads it back', async () => {
    const { pc, journal } = await lab();
    const frequency = /Frequency\s+: (\d+\.\d+) ppm/.exec(await pc.executeCommand('chronyc tracking'))?.[1];
    await pc.executeCommand('sudo systemctl stop chrony');
    const drift = await pc.executeCommand('cat /var/lib/chrony/chrony.drift');
    expect(drift).toMatch(/^ {6,}-?\d+\.\d{6} {2,}\d+\.\d{6}$/);
    await pc.executeCommand('sudo systemctl start chrony');
    const text = await journal();
    expect(text).toContain('chronyd exiting');
    expect(text).toMatch(new RegExp(`Frequency -?${frequency!.replace('.', '\\.')} \\+/- \\d+\\.\\d{3} ppm read from /var/lib/chrony/chrony\\.drift`));
  });

  it('[fails before] reset sources is logged and keeps the frequency estimate', async () => {
    const { pc, journal } = await lab();
    const before = /Frequency\s+: (.*)/.exec(await pc.executeCommand('chronyc tracking'))?.[1];
    expect(before).not.toBe('0.000 ppm slow');
    expect(await pc.executeCommand('sudo chronyc reset sources')).toBe('200 OK');
    expect(/Frequency\s+: (.*)/.exec(await pc.executeCommand('chronyc tracking'))?.[1]).toBe(before);
    expect(await journal()).toContain('Reset all sources');
  });

  it('[fails before] a missing chrony.conf is a fatal error of chronyd, and systemctl says the job failed', async () => {
    const { pc, journal } = await lab();
    await pc.executeCommand('sudo rm /etc/chrony/chrony.conf');
    const out = await pc.executeCommand('sudo systemctl restart chrony');
    expect(out).toBe('Job for chrony.service failed because the control process exited with error code.\n'
      + 'See "systemctl status chrony.service" and "journalctl -xeu chrony.service" for details.');
    expect(await pc.executeCommand('journalctl -u chrony -p crit --no-pager'))
      .toContain('Fatal error : Could not open /etc/chrony/chrony.conf : No such file or directory');
  });

  it('[fails before] leapsectz reads the leap seconds of right/UTC and sets the TAI offset once', async () => {
    const { journal } = await lab('leapsectz right/UTC\\n');
    const text = await journal();
    expect(text).toMatch(/starting [\s\S]*Using right\/UTC timezone to obtain leap second data[\s\S]*Selected source[\s\S]*System clock TAI offset set to 37 seconds/);
    expect(text.match(/TAI offset/g)).toHaveLength(1);
  });

  it('[fails before] a leapsectz without leap seconds is ignored, with a warning', async () => {
    const { pc, journal } = await lab('leapsectz UTC\\n');
    expect(await pc.executeCommand('journalctl -u chrony -p warning --no-pager')).toContain('Timezone UTC failed leap second check, ignoring');
    expect(await journal()).not.toContain('TAI offset');
  });
});
