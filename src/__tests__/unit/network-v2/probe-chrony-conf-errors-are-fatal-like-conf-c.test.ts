/**
 * Probe — a chrony.conf that chronyd 4.5 cannot parse stops chronyd, with the message of conf.c.
 *
 * Authority: chrony 4.5 source (tag 4.5): conf.c (CNF_ReadFile, CNF_ParseLine and its dispatch
 * table, command_parse_error `Could not parse %s directive at line %d%s%s`, other_parse_error
 * `%s at line %d%s%s` with `Invalid directive` / `Invalid log parameter`, check_number_of_args
 * `Missing|Too many arguments for %s directive ...`, the `%s directive is no longer supported`
 * warning, parse_include, search_dirs, load_source_file, reload_source_dirs,
 * CNF_SetupAccessRestrictions `Bad subnet in %s/%d`), cmdparse.c (CPS_NormalizeLine: a comment
 * starts only as the first character of a line; CPS_ParseNTPSourceAdd: `key` refuses
 * INACTIVE_AUTHKEY, which srcparams.h defines as 0; CPS_ParseAllowDeny), client.c
 * (process_cmd_allowdeny, STT_BADSUBNET `507 Bad subnet`), cmdmon.c (handle_allowdeny,
 * handle_reload_sources). glibc 2.35 posix/glob.c settles `include` (GLOB_ERR | GLOB_NOMAGIC).
 *
 * Measured before the fix: every line the parser could not read was put aside in a list nobody
 * read, and chronyd started anyway, so a typo silently dropped a directive; a `#` after a
 * directive was taken for a comment; `key 0` was accepted; a /33 was ignored; `include` and
 * `confdir` were unknown, so an included file was never read; `commandkey` wrote nothing;
 * `chronyc reload sources` answered `200 OK` without reading the sourcedir files again, and
 * `chronyc allow 10.0.0.0/33` refused the address instead of answering `507 Bad subnet`.
 *
 * `git stash push -- src/network`: 12 of the 13 cases fail before the fix. The witness (the
 * lab's own chrony.conf starts and selects the router, with no fatal line) passes either way:
 * it proves the lab is sound.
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

const CONF = '/etc/chrony/chrony.conf';
const BASE = 'server 10.0.3.1 iburst\nmakestep 1.0 3\ndriftfile /var/lib/chrony/chrony.drift\n';
const JOB_FAILED = 'Job for chrony.service failed because the control process exited with error code.\n'
  + 'See "systemctl status chrony.service" and "journalctl -xeu chrony.service" for details.';

async function writeFile(pc: LinuxPC, path: string, text: string): Promise<void> {
  await pc.executeCommand(`sudo mkdir -p ${path.slice(0, path.lastIndexOf('/'))}`);
  await pc.executeCommand(`printf '${text.replace(/\n/g, '\\n')}' | sudo tee ${path} > /dev/null`);
}

async function lab(conf: string, files: Readonly<Record<string, string>> = {}) {
  const srv = new CiscoRouter(`S${++serial}`);
  const pc = new LinuxPC(`L${++serial}`);
  new Cable(`c${serial}`).connect(srv.getPort('GigabitEthernet0/0')!, pc.getPort('eth0')!);
  for (const c of ['enable', 'configure terminal', 'interface GigabitEthernet0/0',
    'ip address 10.0.3.1 255.255.255.0', 'no shutdown', 'exit', 'ntp master 2', 'end']) await srv.executeCommand(c);
  await pc.executeCommand('sudo ip addr add 10.0.3.2/24 dev eth0');
  for (const [path, text] of Object.entries(files)) await writeFile(pc, path, text);
  await writeFile(pc, CONF, conf);
  const restart = await pc.executeCommand('sudo systemctl restart chrony');
  converge(clock);
  const journal = (priority: string) => pc.executeCommand(`journalctl -u chrony -p ${priority} --no-pager`);
  return { pc, restart, journal };
}

async function expectFatal(conf: string, message: string, files: Readonly<Record<string, string>> = {}): Promise<void> {
  const { pc, restart, journal } = await lab(conf, files);
  expect(restart).toBe(JOB_FAILED);
  expect(await journal('crit')).toContain(`Fatal error : ${message}`);
  expect(await pc.executeCommand('systemctl is-active chrony')).not.toBe('active');
}

describe('chronyd 4.5 refuses a chrony.conf it cannot parse', () => {
  it('[witness] the lab configuration starts, selects the router and writes no fatal line', async () => {
    const { pc, restart, journal } = await lab(BASE);
    expect(restart).toBe('');
    expect(await pc.executeCommand('chronyc sources')).toContain('^* 10.0.3.1');
    expect(await journal('crit')).not.toContain('Fatal error');
  });

  it('[fails before] an unknown directive is fatal and names its line and file', async () => {
    await expectFatal(`${BASE}zzzz 42\n`, `Invalid directive at line 4 in file ${CONF}`);
  });

  it('[fails before] a directive missing an argument is fatal', async () => {
    await expectFatal(`${BASE}maxchange 1000 1\n`, `Missing arguments for maxchange directive at line 4 in file ${CONF}`);
  });

  it('[fails before] a directive given one argument too many is fatal', async () => {
    await expectFatal(`${BASE}rtcsync yes\n`, `Too many arguments for rtcsync directive at line 4 in file ${CONF}`);
  });

  it('[fails before] a # after a directive is not a comment, so the server line cannot be parsed', async () => {
    await expectFatal(`${BASE}server 10.0.3.9 iburst # spare\n`, `Could not parse server directive at line 4 in file ${CONF}`);
  });

  it('[fails before] a log name chronyd does not know is fatal', async () => {
    await expectFatal(`${BASE}log trackin\n`, `Invalid log parameter at line 4 in file ${CONF}`);
  });

  it('[fails before] key 0 is the inactive key, refused by the server line', async () => {
    await expectFatal(`${BASE}server 10.0.3.9 key 0\n`, `Could not parse server directive at line 4 in file ${CONF}`);
  });

  it('[fails before] a subnet longer than the address is fatal once the restrictions are set up', async () => {
    await expectFatal(`${BASE}allow 10.0.0.0/33\n`, 'Bad subnet in 10.0.0.0/33');
  });

  it('[fails before] a directive chronyd no longer supports is a warning, and chronyd starts', async () => {
    const { pc, restart, journal } = await lab(`${BASE}commandkey 1\n`);
    expect(restart).toBe('');
    expect(await journal('warning')).toContain('commandkey directive is no longer supported');
    expect(await pc.executeCommand('systemctl is-active chrony')).toBe('active');
  });

  it('[fails before] include reads the files its pattern matches, and what they say is applied', async () => {
    const { pc, restart } = await lab(`${BASE}include /etc/chrony/conf.d/*.conf\n`, {
      '/etc/chrony/conf.d/lan.conf': 'allow 192.168.1.0/24\n',
    });
    expect(restart).toBe('');
    expect(await pc.executeCommand('sudo chronyc accheck 192.168.1.5')).toBe('208 Access allowed');
  });

  it('[fails before] an error in an included file names that file', async () => {
    await expectFatal(`${BASE}confdir /etc/chrony/conf.d\n`, 'Invalid directive at line 2 in file /etc/chrony/conf.d/bad.conf', {
      '/etc/chrony/conf.d/bad.conf': 'allow 192.168.1.0/24\nzzzz\n',
    });
  });

  it('[fails before] chronyc reload sources reads the sourcedir files again', async () => {
    const { pc, restart } = await lab('sourcedir /etc/chrony/sources.d\nmakestep 1.0 3\n');
    expect(restart).toBe('');
    expect(await pc.executeCommand('chronyc sources')).not.toContain('10.0.3.1');
    await writeFile(pc, '/etc/chrony/sources.d/lab.sources', 'server 10.0.3.1 iburst\n');
    expect(await pc.executeCommand('sudo chronyc reload sources')).toBe('200 OK');
    converge(clock);
    expect(await pc.executeCommand('chronyc sources')).toContain('10.0.3.1');
  });

  it('[fails before] chronyc allow with a subnet longer than the address is refused by the daemon', async () => {
    const { pc } = await lab(BASE);
    expect(await pc.executeCommand('sudo chronyc allow 10.0.0.0/33')).toBe('507 Bad subnet');
  });
});
