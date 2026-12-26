/*
 * aa-logprof, aa-genprof, aa-autodep, aa-cleanprof and aa-unconfined, which did not exist (`No such file or directory`, though dpkg installed
 * apparmor-utils). Ported from AppArmor v3.0.4: src/utils/aa-{logprof,genprof,autodep,cleanprof,unconfined} and src/utils/apparmor/{aa,ui,logparser,
 * severity,aare,cleanprofile,profile_storage,profile_list}.py, rule/*.py, logprof.conf and severity.db; the fields of a record as libapparmor reads them
 * (libraries/libapparmor/src/grammar.y).
 * The keys are typed in a terminal session: ui.py reads them through termios, and a pipe is refused with its error (--json does read a pipe).
 * Discriminated on the parent commit: all the cases but one fall. Passes either way: the WITNESS, a script in complain mode whose accesses are logged
 * and which breaks when it is enforced without having been learnt.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import type { RemoteLessController } from '@/terminal/editors/RemoteEditorController';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';

const PROFILE = '/etc/apparmor.d/opt.job.sh';
const FACTORY = ['abi <abi/3.0>,', '', 'include <tunables/global>', '', '/opt/job.sh flags=(complain) {', '  include <abstractions/base>', '  include <abstractions/bash>', '', '  /opt/job.sh r,', '  /usr/bin/bash ix,', '', '}'].join('\\n');

let server: LinuxServer;
const run = async (command: string): Promise<string> => String(await server.executeCommand(command)).replace(/\n$/, '');
const settle = async (): Promise<void> => { for (let turn = 0; turn < 30; turn++) await new Promise((done) => setTimeout(done, 1)); };

async function terminal() {
  const session = new LinuxTerminalSession('t', server);
  await settle();
  const press = async (...names: string[]): Promise<void> => {
    for (const key of names) {
      session.handleKey({ key, ctrlKey: false, altKey: false, metaKey: false, shiftKey: false });
      await settle();
    }
  };
  const type = async (line: string): Promise<void> => {
    session.setInput(line);
    session.setInputBuf(line);
    await press('Enter');
  };
  return { session, press, type, shown: () => session.lines.map(({ text }) => text) };
}

const answering = async (keys: string, command: string, path?: string): Promise<string> => {
  const { press, type, shown } = await terminal();
  await type(command);
  for (const key of keys) {
    if (key === '~') await type(path ?? '');
    else await press(key);
  }
  return shown().join('\n');
};
const profile = async (): Promise<string[]> => (await run(`cat ${PROFILE}`)).split('\n').filter((line) => line !== '' && !line.startsWith('#'));

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'SRV');
  await run('apt-get install -y apparmor-utils');
  await run('mkdir -p /srv/data; echo secret > /srv/data/in.txt');
  await run("printf '#!/bin/bash\\ncat /srv/data/in.txt\\necho done > /srv/data/out.log\\n' > /opt/job.sh; chmod 755 /opt/job.sh");
  await run(`printf '${FACTORY}\\n' > ${PROFILE}; apparmor_parser -r ${PROFILE}`);
});

it('WITNESS: complain mode logs what the script does, and enforcing it unlearnt breaks it', async () => {
  expect(await run('/opt/job.sh')).toBe('secret');
  expect(await run("grep -c 'ALLOWED.*srv/data/in.txt' /var/log/audit/audit.log")).toBe('1');
  await run('aa-enforce /opt/job.sh');
  expect(await run('/opt/job.sh')).toMatch(/bin\/cat: Permission denied\n.*out\.log: Permission denied$/);
});

describe('aa-logprof', () => {
  it('learns the script, which then works in enforce mode', async () => {
    await run('/opt/job.sh');
    const said = await answering('iaa2as', 'sudo aa-logprof');
    expect(said).toContain(['Updating AppArmor profiles in /etc/apparmor.d.', 'Reading log entries from /var/log/audit/audit.log.', '', 'Profile:  /opt/job.sh', 'Execute:  /usr/bin/cat', 'Severity: unknown', '',
      '[(I)nherit] / (C)hild / (N)amed / (X) ix On / (D)eny / Abo(r)t / (F)inish'].join('\n'));
    expect(said).toContain(['Complain-mode changes:', '', 'Profile:  /opt/job.sh', 'Path:     /srv/data/out.log', 'New Mode: w', 'Severity: 6', '', ' [1 - /srv/data/out.log w,]',
      '(A)llow / [(D)eny] / (I)gnore / (G)lob / Glob with (E)xtension / (N)ew / Audi(t) / Abo(r)t / (F)inish'].join('\n'));
    expect(said).toContain('Adding /srv/data/in.txt r, to profile.');
    expect(said).toContain('= Changed Local Profiles =\n\nThe following local profiles were changed. Would you like to save them?\n\n [1 - /opt/job.sh]\n(S)ave Changes / ');
    expect(await profile()).toEqual([
      'abi <abi/3.0>,', 'include <tunables/global>', '/opt/job.sh flags=(complain) {', '  include <abstractions/base>', '  include <abstractions/bash>', '  /etc/ld.so.cache r,', '  /opt/job.sh r,',
      '  /srv/data/in.txt r,', '  /srv/data/out.log w,', '  /usr/bin/bash ix,', '  /usr/bin/cat mrix,', '}',
    ]);
    await run('aa-enforce /opt/job.sh; rm /srv/data/out.log');
    expect(await run('aa-status | sed -n "/enforce mode/,/complain mode/p" | grep -c job.sh')).toBe('1');
    expect(await run('/opt/job.sh; cat /srv/data/out.log')).toBe('secret\ndone');
    expect(await run('echo x >> /opt/job.sh; echo "cat /etc/hostname" >> /opt/job.sh; /opt/job.sh 2>&1 | tail -1')).toContain('Permission denied');
  });

  it('proposes the abstractions that cover an access, globs, and new paths', async () => {
    await run('/opt/job.sh');
    const said = await answering('igean~a1as', 'sudo aa-logprof', '/etc/ld.so.*');
    expect(said).toContain('  1 - /srv/data/out.log w, \n [2 - /srv/data/* w,]');
    expect(said).toContain('Adding /srv/data/* w, to profile.');
    expect(said).toContain('Adding /etc/ld.so.* r, to profile.');
    expect(said).toMatch(/ \[1 - include <abstractions\/[^>]+>\]\n/);
    expect(await profile()).toContainEqual(expect.stringMatching(/^ {2}include <abstractions\/(?!base|bash)/));
  });

  it('denies, audits and drops the owner', async () => {
    await run('/opt/job.sh');
    await answering('dtdry', 'sudo aa-logprof');
    expect(await profile()).toHaveLength(8);
    expect(await answering('dtds', 'sudo aa-logprof')).toContain('Audi(t) off');
    expect(await profile()).toEqual(expect.arrayContaining(['  deny /usr/bin/cat x,', '  audit deny /srv/data/out.log w,']));
  });

  it('gives the program its own profile', async () => {
    await run("sed -i 's/^cat/head -1/' /opt/job.sh; /opt/job.sh");
    const said = await answering('pyaaaas', 'sudo aa-logprof');
    expect(said).toContain('Should AppArmor sanitise the environment when\nswitching profiles?');
    expect(said).toContain('Writing updated profile for /usr/bin/head.');
    expect(await profile()).toContain('  /usr/bin/head Px,');
    expect(await run('cat /etc/apparmor.d/usr.bin.head')).toContain('/usr/bin/head flags=(complain) {\n  include <abstractions/base>\n');
  });

  it('shows the changes in less, then abandons them', async () => {
    await run('/opt/job.sh');
    const { session, press, type, shown } = await terminal();
    await type('sudo aa-logprof');
    await press(...'iaaav');
    const pager = session.currentInputMode as { readonly controller: RemoteLessController };
    expect(session.currentInputMode.type).toBe('remote-editor');
    expect(pager.controller.screen.rows.map(({ text }) => text)).toEqual(expect.arrayContaining(['@@ -5,8 +6,12 @@ include <tunables/global>', '+  /srv/data/out.log w,']));
    pager.controller.applyKey({ key: 'q' });
    await settle();
    expect(session.currentInputMode.type).not.toBe('remote-editor');
    await press('r', 'y');
    expect(shown().slice(-5).join('\n')).toBe('\nAre you sure you want to abandon this set of profile changes and exit?\n\n(Y)es / [(N)o]\nAbandoning all changes.');
    expect(await profile()).toHaveLength(8);
  });

  it('refuses the keys of a pipe', async () => {
    await run('/opt/job.sh');
    const said = await run('printf iaaas | aa-logprof 2>&1');
    expect(said).toMatch(/\(F\)inish\ntermios\.error: \(25, 'Inappropriate ioctl for device'\)\n\n\nAn unexpected error occoured!\n\nFor details, see \/tmp\/apparmor-bugreport-\S+\.txt\nPlease consider/);
    expect(await run('ls /tmp/apparmor-bugreport-*.txt | wc -l')).toBe('1');
    expect(await profile()).toHaveLength(8);
  });

  it('reads the kernel log and answers in JSON', async () => {
    await run("printf 'Dec 26 10:00:00 SRV kernel: [ 9.1] audit: type=1400 audit(1766743200.000:9): apparmor=\"ALLOWED\" operation=\"capable\" profile=\"/opt/job.sh\" pid=9 comm=\"job.sh\" capability=21 capname=\"sys_admin\"\\n' > /tmp/kernel.log");
    const said = await run(`printf '{"dialog":"promptuser","response_key":"f","selected":0}\\n' | aa-logprof -j -f /tmp/kernel.log`);
    expect(said.split('\n')[0]).toBe('{"dialog": "apparmor-json-version","data": "2.12"}');
    expect(said).toContain('"headers": {"Profile": "/opt/job.sh","Capability": "sys_admin","Severity": "10"},"explanation": null,"options": ["capability sys_admin,"]');
  });

  it.each([
    ['aa-logprof -f /nowhere', '\nERROR: The logfile /nowhere does not exist. Please check the path.\n1'],
    ['aa-logprof zut', 'usage: aa-logprof [-h] [-d DIR] [-f FILE] [-m MARK] [-j]\naa-logprof: error: unrecognized arguments: zut\n2'],
    ['aa-genprof zut', "\nERROR: Can't find zut in the system path list. If the name of the application\nis correct, please run 'which zut' as a user with correct PATH\nenvironment set up in order to find the fully-qualified path and\nuse the full path as parameter.\n1"],
  ])('%s', async (command, answer) => { expect(await run(`${command}; echo $?`)).toBe(answer); });
});

describe('aa-genprof', () => {
  it('learns what runs in another window, one key per answer', async () => {
    await run(`rm ${PROFILE}; aa-remove-unknown`);
    const { session, press, type, shown } = await terminal();
    await type('sudo aa-genprof /opt/job.sh');
    expect(shown().at(-1)).toBe('[(S)can system log for AppArmor events] / (F)inish');
    expect(await run('cat /proc/sys/kernel/printk_ratelimit')).toBe('0');
    expect(await run('/opt/job.sh')).toBe('secret');
    await press('s');
    expect(shown()).toContain('Execute:  /usr/bin/cat');
    await press('i', 'n');
    expect(session.getPrompt()).toBe('Enter new path: ');
    await type('/srv/data/*.log');
    expect(shown()).toContain(' [2 - /srv/data/*.log w,]');
    await press('a', 'a', 'ArrowDown', 'a', 's');
    expect(shown().at(-1)).toBe('[(S)can system log for AppArmor events] / (F)inish');
    await press('f');
    expect(shown().at(-1)).toBe('Finished generating profile for /opt/job.sh.');
    expect(await run('cat /proc/sys/kernel/printk_ratelimit')).toBe('5');
    expect(await run('aa-status | sed -n "/enforce mode/,/complain mode/p" | grep -c job.sh')).toBe('1');
    expect(await run('/opt/job.sh')).toBe('secret');
  });
});

describe('the other tools', () => {
  it('aa-autodep guesses a profile once', async () => {
    await run('rm ' + PROFILE);
    expect(await run('aa-autodep /opt/job.sh')).toBe('Writing updated profile for /opt/job.sh.');
    expect(await profile()).toEqual(FACTORY.split('\\n').filter((line) => line !== ''));
    expect(await run('aa-autodep /opt/job.sh')).toBe('Profile for /opt/job.sh already exists - skipping.');
    expect(await run('aa-autodep cat')).toContain('/usr/bin/cat is currently marked as a program that should not have its own\nprofile.');
  });

  it('aa-cleanprof removes what the includes and the globs already allow', async () => {
    await run(`sed -i '/^}/d' ${PROFILE}; printf '  /srv/data/* r,\\n  /srv/data/in.txt r,\\n  /dev/null rw,\\n}\\n' >> ${PROFILE}`);
    expect(await run('aa-cleanprof -s /opt/job.sh')).toMatch(/^\nDeleted [1-9]\d* rules\.\nWriting updated profile for \/opt\/job\.sh\.$/);
    const kept = await profile();
    expect(kept).toContain('  /srv/data/* r,');
    expect(kept).not.toContain('  /srv/data/in.txt r,');
    expect(kept).not.toContain('  /dev/null rw,');
  });

  it('aa-unconfined lists the listeners without a profile', async () => {
    const pid = await run('systemctl show -p MainPID --value chrony');
    const listed = (await run('aa-unconfined')).split('\n');
    expect(listed).toContain(`${pid} /usr/sbin/chronyd not confined`);
    expect(listed.length).toBeLessThan((await run('aa-unconfined --paranoid')).split('\n').length);
  });
});
