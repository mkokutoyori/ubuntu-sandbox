/*
 * The last utilities of the ASA: `show|clear counters`, `show processes cpu-usage`, `show tech-support`, `console timeout` and
 * `help COMMAND`. Authority: ASA command reference (show counters, clear counters, show processes, show tech-support, console timeout, help).
 * Before the change the commands were refused: every case falls but the witness (the ping).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AsaTerminalSession } from '@/terminal/sessions/AsaTerminalSession';
import type { ICLIDevice } from '@/network';
import { asaSite, LEFT, reaches, resetLab } from '../../../support/asaTunnelLab';

beforeEach(resetLab);
afterEach(() => { vi.useRealTimers(); });

const lab = () => asaSite('ASA1', LEFT);

describe('support views', () => {
  it('witness: the host reaches the firewall', async () => {
    expect(await reaches((await lab()).host, '10.1.1.1')).toBe(true);
  });

  it('counts what the ASA receives and sends for itself, and clears it', async () => {
    const { run, host } = await lab();
    await reaches(host, '10.1.1.1', 3);
    run('clear counters');
    await reaches(host, '10.1.1.1', 3);
    expect(run('show counters protocol ip')).toBe([
      'Protocol     Counter                     Value      Context', 'IP           IN_PKTS                         3      Summary', 'IP           OUT_PKTS                        3      Summary',
    ].join('\n'));
    expect(run('show counters all protocol IP:IN_PKTS')).toMatch(/IN_PKTS +3 {6}single_vf$/);
    expect(run('show counters threshold 4')).toBe('Protocol     Counter                     Value      Context');
    run('clear counters');
    expect(run('show counters')).not.toContain('IP ');
    expect(run('show counters context zorg')).toMatch(/ERROR: %/);
  });

  it('gives the CPU to the data path, the only thread that is measured', async () => {
    const { run } = await lab();
    expect(run('show processes cpu-usage')).toMatch(/^PC +Thread +5Sec +1Min +5Min +Process\n- +- +\d+\.\d% +\d+\.\d% +\d+\.\d% +DATAPATH-0-2332$/);
    expect(run('show processes cpu-usage non-zero')).not.toContain('DATAPATH');
  });

  it('gathers the views for the support, without the configuration on request, in a file on request', async () => {
    const { run } = await lab();
    const report = run('show tech-support');
    expect(report).toContain('------------------ show version ------------------');
    expect(report).toContain('access-list VPN extended permit ip');
    expect(report).not.toMatch(/ERROR|% Invalid/);
    for (const view of ['show interface', 'show route', 'show failover', 'show memory']) expect(report).toContain(`------------------ ${view} ------------------\n\n${run(view).split('\n')[0]}`);
    expect(run('show tech-support no-config')).not.toContain('access-list VPN extended');
    expect(run('show tech-support file disk0:report.txt')).toBe('');
    expect(run('more disk0:report.txt')).toContain('------------------ show version ------------------');
    expect(run('show tech-support file disk0:none/report.txt')).toMatch(/No such file or directory/);
    expect(run('show tech-support zorg')).toMatch(/ERROR: %/);
  });

  it('describes a command from its own declaration', async () => {
    const { run } = await lab();
    expect(run('help rename')).toMatch(/^USAGE:\n\n {8}rename .*\n\nDESCRIPTION:\n\nrename +Rename a file/);
    expect(run('help command-alias')).toContain('[no] command-alias {exec|configure|interface} <alias> <original>');
    expect(run('help command-alias')).toMatch(/^<alias> +New name of the command$/m);
    expect(run('help')).toMatch(/^ {2}interface +/m);
    expect(run('help zorglub')).toMatch(/ERROR: %/);
  });
});

describe('console timeout', () => {
  async function idle(...lines: string[]) {
    const site = await lab();
    site.run('enable password Secret123', 'username admin password Secret123 privilege 15', ...lines);
    const session = new AsaTerminalSession('t', site.fw as unknown as ICLIDevice);
    await session.init();
    return { ...site, session };
  }

  it('is kept in the configuration within its bounds', async () => {
    const { run } = await lab();
    run('console timeout 15');
    expect(run('show running-config')).toContain('\nconsole timeout 15\n');
    run('no console timeout');
    expect(run('show running-config')).not.toContain('console timeout');
    expect(run('console timeout 61')).toMatch(/ERROR: %/);
  });

  it('takes an authenticated enable session back to user EXEC, and leaves the others alone', async () => {
    const { fw, run } = await idle('console timeout 5');
    const shell = fw.getShell();
    shell.execute('enable');
    expect(shell.consoleIdleMs()).toBe(0);
    run('aaa authentication enable console LOCAL');
    expect(shell.consoleIdleMs()).toBe(300_000);
    shell.consoleIdled();
    expect(shell.execute('show running-config')).toMatch(/ERROR: %/);
    expect(shell.consoleIdleMs()).toBe(0);
  });

  it('asks an authenticated serial console to log in again', async () => {
    const { fw } = await idle('console timeout 5', 'aaa authentication serial console LOCAL');
    const shell = fw.getShell();
    expect(shell.consoleIdleMs()).toBe(300_000);
    expect(shell.consoleIdled()).toBe(true);
  });
});
