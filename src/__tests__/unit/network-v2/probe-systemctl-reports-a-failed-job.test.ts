/*
 * Probe - what systemctl says when the daemon refuses its configuration, and the job verbs it lacked. Ported from systemd-stable v249.11:
 * src/shared/bus-wait-for-jobs.c (log_job_error_with_service_result, check_wait_response) and src/systemctl/systemctl.c (the verb table).
 * systemctl prints "Job for X failed" and names the two commands to run; the words of the daemon go to the journal, tagged with its name.
 * A failed ExecReload leaves the Result of the unit at success, so the sentence has no "because".
 *
 * Measured before (git stash push -u -- src/network): 6 of the 7 cases fall. systemctl printed the text of nginx itself, a reload of a stopped
 * unit had a message systemd does not have, and reload-or-restart, try-restart and their aliases were unknown verbs.
 * Passes either way: the witness (a valid configuration is reloaded in silence).
 * The eighth case came later: src/core/execute.c exec_context_init/exec_params give the output of a service the priority LOG_DAEMON|LOG_INFO
 * (SyslogLevel= defaults to info), so the words of nginx are info and only the job result is err. It falls on the parent commit.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

const DETAILS = 'See "systemctl status nginx.service" and "journalctl -xeu nginx.service" for details.';
let server: LinuxServer;
const run = (command: string): Promise<string> => server.executeCommand(command);

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'srv');
  server.powerOn();
  await run('systemctl start nginx');
});

describe('systemctl and a daemon that refuses its configuration', () => {
  it('witness: a valid configuration is reloaded in silence', async () => {
    expect((await run('systemctl reload nginx; echo $?')).trim()).toBe('0');
  });

  it('a failed reload names the job, keeps the unit running and journals the words of nginx', async () => {
    await run('echo "foo;" > /etc/nginx/conf.d/x.conf');
    expect((await run('systemctl reload nginx; echo $?')).trim()).toBe(`Job for nginx.service failed.\n${DETAILS}\n1`);
    expect((await run('systemctl is-active nginx')).trim()).toBe('active');
    expect(await run('journalctl -u nginx --no-pager')).toMatch(/nginx\[\d+\]: nginx: \[emerg\] unknown directive "foo" in \/etc\/nginx\/conf\.d\/x\.conf:1/);
  });

  it('a failed restart says why and journals the test of the configuration', async () => {
    await run('echo "foo;" > /etc/nginx/conf.d/x.conf');
    expect((await run('systemctl restart nginx; echo $?')).trim())
      .toBe(`Job for nginx.service failed because the control process exited with error code.\n${DETAILS}\n1`);
    expect(await run('journalctl -u nginx --no-pager')).toMatch(/nginx: configuration file \/etc\/nginx\/nginx\.conf test failed\n.*Control process exited, code=exited, status=1\/FAILURE/);
  });

  it('the words of the daemon are journaled at the level info, the failure of the job at the level err', async () => {
    await run('echo "foo;" > /etc/nginx/conf.d/x.conf');
    await run('systemctl restart nginx');
    const errors = await run('journalctl -u nginx -p err --no-pager');
    expect(errors).toContain('Failed to start A high performance web server');
    expect(errors).not.toContain('[emerg]');
    expect(await run('journalctl -u nginx -p info --no-pager')).toContain('nginx: [emerg] unknown directive "foo"');
  });

  it('apache2 answers the same way, through apachectl', async () => {
    await run('systemctl stop nginx; systemctl start apache2; rm /etc/apache2/ports.conf');
    expect(await run('systemctl reload apache2')).toContain('Job for apache2.service failed.\n');
    expect(await run('journalctl -u apache2 --no-pager')).toMatch(/apachectl\[\d+\]: Action 'graceful' failed\./);
  });

  it('a stopped unit cannot be reloaded', async () => {
    await run('systemctl stop nginx');
    expect((await run('systemctl reload nginx; echo $?')).trim()).toBe('nginx.service is not active, cannot reload.\n1');
  });

  it('try-restart and its aliases leave a stopped unit stopped', async () => {
    await run('systemctl stop nginx');
    expect((await run('for verb in try-restart condrestart try-reload-or-restart force-reload; do systemctl $verb nginx || echo $verb; done; systemctl is-active nginx')).trim()).toBe('inactive');
  });

  it('reload-or-restart starts a stopped unit and reloads a running one', async () => {
    await run('systemctl stop nginx; systemctl reload-or-restart nginx');
    expect((await run('systemctl is-active nginx')).trim()).toBe('active');
    await run('systemctl reload-or-restart nginx');
    expect(await run('journalctl -u nginx --no-pager | tail -n 1')).toContain('Reloaded A high performance web server');
  });
});
