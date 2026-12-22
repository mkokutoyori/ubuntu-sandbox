/*
 * Probe: sudo read its command line with a regular expression of eight flag letters and a hand-made `-u USER`, then translated
 * `-i`/`-s` into `su - USER -c …` run AFTER it had already switched to the target user. Measured on a production-defaults Ubuntu
 * server, as root: `sudo -u alice -i whoami` answered `su: Authentication failure` (su asked alice's password), `sudo -iu alice
 * pwd` answered `bash: -iu: command not found`, `sudo --user=alice whoami` ran a command named `--user=alice`, a bare `sudo`
 * printed an invented two-line usage, `sudo -l -U zoe` (zoe outside sudoers) answered "zoe is not in the sudoers file", the
 * refusal carried one space where sudo writes two, an unknown runas user read `sudo: unknown user: x`, and auth.log logged
 * `COMMAND=/usr/bin/useradd` for a binary sudo finds in /usr/sbin.
 *
 * The authority is sudo 1.9.9 (the version jammy ships, 1.9.9-1ubuntu2): src/parse_args.c at tag SUDO_1_9_9 (option table,
 * getopt_long loop with interleaved VAR=value, usage(), usage_excl(), the -i/-s argv rewrite and its escaping), src/sudo_usage.h.in
 * and lib/util/lbuf.c (the usage lines and their wrapping), plugins/sudoers/logging.c (log_denial wording), parse.c
 * (display_privs "User %s is not allowed to run sudo on %s.", display_cmnd), policy.c (unknown -U user) and sudoers.c; the
 * usage strings, the SELinux options and the sudo-i PAM service were checked in the jammy binary package.
 *
 * A second defect surfaced while measuring: `sudo bash script.sh` ran the script twice, once as the caller and once elevated,
 * because the async script path started the script before handing the same thunk to the elevated runner.
 *
 * Discriminated with git stash on src/network: 13 of 15 cases fall before the fix. The two that pass either way are the
 * WITNESS (`sudo -u alice whoami` is alice) and a non-regression (`sudo -l -U alice` lists her rule).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const USAGE = [
  'usage: sudo -h | -K | -k | -V',
  'usage: sudo -v [-ABknS] [-g group] [-h host] [-p prompt] [-u user]',
  'usage: sudo -l [-ABknS] [-g group] [-h host] [-p prompt] [-U user] [-u user]',
  '            [command]',
  'usage: sudo [-ABbEHknPS] [-r role] [-t type] [-C num] [-D directory] [-g group]',
  '            [-h host] [-p prompt] [-R directory] [-T timeout] [-u user]',
  '            [VAR=value] [-i|-s] [<command>]',
  'usage: sudo -e [-ABknS] [-r role] [-t type] [-C num] [-D directory] [-g group]',
  '            [-h host] [-p prompt] [-R directory] [-T timeout] [-u user] file ...',
].join('\n');

let server: LinuxServer;

beforeEach(async () => {
  restoreProductionDefaults();
  server = new LinuxServer('linux-server', 'S');
  await server.executeCommand('useradd -m -s /bin/bash zoe');
});

const run = (line: string): Promise<string> => server.executeCommand(line);
const leaveShell = (): void => {
  (server as unknown as { executor: { handleExit(): unknown } }).executor.handleExit();
};

describe('sudo reads its options like sudo 1.9.9', () => {
  it('WITNESS: sudo -u alice whoami runs as alice', async () => {
    expect(await run('sudo -u alice whoami')).toBe('alice');
  });

  it('sudo -u alice -i whoami runs a login shell as alice without asking her password', async () => {
    expect(await run('sudo -u alice -i whoami')).toBe('alice');
  });

  it('grouped options: sudo -iu alice pwd lands in her home', async () => {
    expect(await run('sudo -iu alice pwd')).toBe('/home/alice');
  });

  it('long options: sudo --user=alice whoami', async () => {
    expect(await run('sudo --user=alice whoami')).toBe('alice');
  });

  it('an unknown option is getopt\'s diagnostic followed by the usage', async () => {
    expect(await run('sudo -Z ls')).toBe(`sudo: invalid option -- 'Z'\n${USAGE}`);
  });

  it('a bare sudo prints the real usage, wrapped like sudo_lbuf at 80 columns', async () => {
    expect(await run('sudo')).toBe(USAGE);
  });

  it('-U without -l is refused with its own warning', async () => {
    expect(await run('sudo -U zoe whoami')).toBe(`sudo: the -U option may only be used with the -l option\n${USAGE}`);
  });

  it('non-regression: sudo -l -U alice lists her rule', async () => {
    expect(await run('sudo -l -U alice')).toMatch(/^User alice may run the following commands on S:\n {4}\(ALL : ALL\) ALL$/m);
  });

  it('sudo -l -U for a user outside sudoers says so in display_privs\' words', async () => {
    expect(await run('sudo -l -U zoe')).toBe('User zoe is not allowed to run sudo on S.');
  });

  it('a user outside sudoers is refused with the two spaces of log_denial', async () => {
    expect(await run('su zoe --session-command "sudo whoami"')).toBe('zoe is not in the sudoers file.  This incident will be reported.');
  });

  it('an unknown runas user reads "unknown user NAME"', async () => {
    expect(await run('sudo -u nobodyx whoami')).toBe('sudo: unknown user nobodyx');
  });

  it('sudo -i logs the target shell under the sudo-i PAM service, with no su in between', async () => {
    await run('sudo -u alice -i whoami');
    const log = await run('grep -E "sudo|su\\[" /var/log/auth.log');
    expect(log).toMatch(/sudo: {5}root : TTY=pts\/0 ; PWD=\/root ; USER=alice ; COMMAND=\/bin\/bash -c whoami$/m);
    expect(log).toMatch(/sudo: pam_unix\(sudo-i:session\): session opened for user alice\(uid=\d+\) by root\(uid=0\)/);
    expect(log).not.toMatch(/su\[\d+\]/);
  });

  it('the logged command is the binary sudo finds along secure_path', async () => {
    await run('sudo useradd -m bob');
    expect(await run('grep COMMAND /var/log/auth.log')).toMatch(/COMMAND=\/usr\/sbin\/useradd -m bob$/m);
  });

  it('an interactive sudo -u alice -i stays alice in her home until exit', async () => {
    await run('sudo -u alice -i');
    expect(await run('whoami')).toBe('alice');
    expect(await run('pwd')).toBe('/home/alice');
    leaveShell();
    expect(await run('whoami')).toBe('root');
  });

  it('sudo bash script.sh runs the script once', async () => {
    await run('printf "echo y >> /tmp/g\\n" > /tmp/s.sh');
    await run('sudo bash /tmp/s.sh');
    expect(await run('wc -l < /tmp/g')).toBe('1');
  });
});
