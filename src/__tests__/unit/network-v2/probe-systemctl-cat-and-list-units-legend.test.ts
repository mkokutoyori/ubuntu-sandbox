/*
 * `systemctl cat` did not read the unit file: it rebuilt a service body from the model ([Service] Type=, ExecStart=,
 * User=, then `WantedBy=multi-user.target` for every unit), so `systemctl cat apt-daily.timer` printed a [Service]
 * section the timer file does not have, a drop-in was never shown, a masked unit printed its vendor file and only the
 * first operand was read. It is now a port of systemd v249 src/systemctl/systemctl-edit.c (cat) and
 * src/shared/pretty-print.c (cat_files, cat_file): "# <path>" then the file as it is on disk, each drop-in after a blank
 * line, "# Unit X is masked." for a masked unit, a blank line between two units, "No files found for X." and exit 1 for
 * a unit with no file.
 *
 * `systemctl list-units` printed its legend whatever it listed. src/systemctl/systemctl-list-units.c prints the
 * LOAD/ACTIVE/SUB explanation only when a row was listed, with no blank line before the count when no job is pending,
 * then "N loaded units listed." alone when `--state=` was given, the "Pass --all" hint only when neither `--all` nor
 * `--state=` was; `--no-legend` drops the header and the legend. A masked unit is reported by `systemctl status` as
 * src/systemctl/systemctl-show.c does for a unit with a load error: "Loaded: masked (Reason: Unit X is masked.)", and its
 * first line carries no description.
 *
 * Measured with `git stash push -- src/network`: 8 of 9 cases fall before the fix. Passing either way: "the default
 * listing keeps its --all hint" is a WITNESS of the footer the simulator already printed right.
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

const server = (): LinuxServer => new LinuxServer('linux-server', 'SRV');

describe('systemctl cat and the list-units legend', () => {
  it('cat prints the timer file as it is on disk', async () => {
    const out = await server().executeCommand('systemctl cat apt-daily.timer');
    expect(out).toMatch(/^# \/lib\/systemd\/system\/apt-daily\.timer\n\[Unit\]\n/);
    expect(out).toMatch(/^\[Timer\]$/m);
    expect(out).toMatch(/^WantedBy=timers\.target$/m);
    expect(out).not.toMatch(/^\[Service\]$/m);
  });

  it('cat shows a drop-in after a blank line', async () => {
    const srv = server();
    await srv.executeCommand('mkdir -p /etc/systemd/system/ssh.service.d; printf "[Service]\\nRestart=always\\n" > /etc/systemd/system/ssh.service.d/override.conf; systemctl daemon-reload');
    expect(await srv.executeCommand('systemctl cat ssh')).toMatch(/\n\n# \/etc\/systemd\/system\/ssh\.service\.d\/override\.conf\n\[Service\]\nRestart=always$/);
  });

  it('cat says a masked unit is masked', async () => {
    const srv = server();
    await srv.executeCommand('systemctl mask cron');
    expect(await srv.executeCommand('systemctl cat cron')).toBe('# Unit cron.service is masked.');
  });

  it('cat reads every operand and fails on the one with no file', async () => {
    const out = await server().executeCommand('systemctl cat nope ssh 2>&1; echo "exit=$?"');
    expect(out).toMatch(/^# \/lib\/systemd\/system\/ssh\.service\n[\s\S]*\nNo files found for nope\.service\.\n/);
    expect(out).toMatch(/^exit=1$/m);
  });

  it('list-units with --state= prints the count alone', async () => {
    const out = await server().executeCommand('systemctl list-units --type=service --state=running');
    expect(out).toMatch(/depend on unit type\.\n\d+ loaded units listed\.$/);
    expect(out).not.toMatch(/Pass --all|To show all installed/);
  });

  it('list-units --no-legend prints the rows only', async () => {
    const out = await server().executeCommand('systemctl list-units --type=service --state=running --no-legend');
    expect(out).toMatch(/^  ssh\.service +loaded active running OpenBSD Secure Shell server$/m);
    expect(out).not.toMatch(/UNIT|LOAD   =|loaded units listed/);
  });

  it('list-units with nothing to list prints no explanation', async () => {
    expect(await server().executeCommand('systemctl list-units --state=nope')).toBe('  UNIT LOAD ACTIVE SUB DESCRIPTION\n0 loaded units listed.');
  });

  it('status reports a masked unit by its load error', async () => {
    const srv = server();
    await srv.executeCommand('systemctl stop cron; systemctl mask cron');
    const out = await srv.executeCommand('systemctl status cron');
    expect(out).toMatch(/^○ cron\.service\n +Loaded: masked \(Reason: Unit cron\.service is masked\.\)$/m);
  });

  it('the default listing keeps its --all hint', async () => {
    expect(await server().executeCommand('systemctl list-units --type=timer')).toMatch(/\d+ loaded units listed\. Pass --all to see loaded but inactive units, too\.\nTo show all installed unit files use 'systemctl list-unit-files'\.$/);
  });
});
