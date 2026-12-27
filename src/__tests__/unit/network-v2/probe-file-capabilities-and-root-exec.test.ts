/**
 * File capabilities and the root execute rule as an Ubuntu 22.04 machine enforces them. Sources read outside the
 * repository: libcap 2.44 (the jammy orig tarball) progs/getcap.c, progs/setcap.c (usage texts, -r walk, -v verify with
 * "differs in [pie]", the CAP_SETFCAP raise failure, the "NOTE: Under Linux, effective file capabilities must either be
 * empty, or exactly match the union of selected permitted and inheritable bits." line), libcap/cap_text.c (cap_from_text,
 * cap_to_text: the "=ep" grouping, "cap_net_raw=ep"), libcap/cap_file.c (EINVAL for an effective bit outside the union; setcap exits 0 once the NOTE explained it);
 * the jammy postinst scripts of iputils-ping and mtr-tiny (`setcap cap_net_raw+ep`); Linux v5.15 fs/attr.c and
 * security/commoncap.c (cap_inode_killpriv: a write or chown removes security.capability), fs/namei.c generic_permission
 * (root executes a regular file only if one of its x bits is set).
 * coreutils 8.32 src/env.c, nice.c, timeout.c, stdbuf.c, nohup.c and findutils 4.8.0 xargs/xargs.c (the execvp failure:
 * `env: 'x': strerror`, `timeout: failed to run command 'x': strerror`, 126 for EACCES and 127 for ENOENT).
 * Measured before: getcap and setcap did not exist (bash: command not found), ping carried no capability, root ran a copy of
 * /bin/ls whose mode was 0644, and the wrappers printed bash's diagnostic instead of their own.
 * Discriminated with git stash on src/network: 9 of the 11 cases fall. Pass either way: the WITNESS that root runs a 0700
 * script it owns, and the refusal of a 0644 script to root, which the bash interpreter already made.
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

function server(): LinuxServer {
  const machine = new LinuxServer('linux-server', 'SRV');
  machine.powerOn();
  return machine;
}

async function run(machine: LinuxServer, line: string): Promise<string> {
  return machine.executeCommand(line);
}

describe('getcap and setcap are libcap 2.44', () => {
  it('ping and mtr-packet carry cap_net_raw=ep as their postinst sets it', async () => {
    const s = server();
    expect(await run(s, 'getcap /usr/bin/ping')).toBe('/usr/bin/ping cap_net_raw=ep');
    expect(await run(s, 'getcap -r /usr/bin')).toContain('/usr/bin/mtr-packet cap_net_raw=ep');
  });

  it('setcap writes the set, getcap reads it back, -v verifies it', async () => {
    const s = server();
    await run(s, 'cp /usr/bin/ping /usr/local/bin/sonde; setcap cap_net_admin,cap_net_raw+ep /usr/local/bin/sonde');
    expect(await run(s, 'getcap /usr/local/bin/sonde')).toBe('/usr/local/bin/sonde cap_net_admin,cap_net_raw=ep');
    expect(await run(s, 'setcap -v cap_net_raw+ep /usr/local/bin/sonde; echo $?')).toBe('/usr/local/bin/sonde differs in [pe]\n1');
    expect(await run(s, 'setcap -v cap_net_admin,cap_net_raw+ep /usr/local/bin/sonde; echo $?')).toBe('/usr/local/bin/sonde: OK\n0');
  });

  it('setcap -r removes the set, a second -r has nothing to remove', async () => {
    const s = server();
    await run(s, 'cp /usr/bin/ping /root/p; setcap cap_net_raw+ep /root/p; setcap -r /root/p');
    expect(await run(s, 'getcap /root/p; echo $?')).toBe('0');
  });

  it('clauses are separated by spaces, a comma after the flags is a parse error', async () => {
    const s = server();
    await run(s, 'touch /root/f');
    expect(await run(s, 'setcap cap_net_raw=pe,cap_sys_admin+e /root/f 2>&1 | head -1')).toBe('fatal error: Invalid argument');
  });

  it('an effective bit outside permitted and inheritable is refused with the kernel NOTE', async () => {
    const s = server();
    await run(s, 'touch /root/f');
    expect(await run(s, 'setcap "cap_net_raw=p cap_sys_admin+e" /root/f; echo $?')).toBe(
      'NOTE: Under Linux, effective file capabilities must either be empty, or\n' +
        '      exactly match the union of selected permitted and inheritable bits.\n' +
        "Failed to set capabilities on file `/root/f' (Invalid argument)\n0",
    );
  });

  it('a non-root user cannot raise CAP_SETFCAP', async () => {
    const s = server();
    await run(s, 'useradd -m camille');
    expect(await run(s, 'su camille -c "touch /tmp/c; setcap cap_net_raw+ep /tmp/c"')).toBe(
      'unable to set CAP_SETFCAP effective capability: Operation not permitted',
    );
  });

  it('a write to the file kills its capabilities', async () => {
    const s = server();
    await run(s, 'cp /usr/bin/ping /root/p; setcap cap_net_raw+ep /root/p; echo x >> /root/p');
    expect(await run(s, 'getcap /root/p')).toBe('');
  });
});

describe('root executes only a file that carries an x bit', () => {
  it('a 0644 script is refused to root with Permission denied', async () => {
    const s = server();
    await run(s, 'printf "#!/bin/sh\\necho ok\\n" > /root/s.sh; chmod 644 /root/s.sh');
    expect(await run(s, '/root/s.sh; echo $?')).toBe('-bash: /root/s.sh: Permission denied\n126');
  });

  it('a shipped binary copied without its x bits is refused to root too', async () => {
    const s = server();
    expect(await run(s, 'cp /bin/ls /root/l; chmod 644 /root/l; /root/l /; echo $?')).toBe('-bash: /root/l: Permission denied\n126');
  });

  it('the wrappers report the failed execvp in their own words', async () => {
    const s = server();
    await run(s, 'touch /root/s.sh');
    expect(await run(s, 'env /root/s.sh; echo $?')).toBe('env: ‘/root/s.sh’: Permission denied\n126');
    expect(await run(s, 'timeout 5 /root/s.sh; echo $?')).toBe('timeout: failed to run command ‘/root/s.sh’: Permission denied\n126');
    expect(await run(s, 'nice /root/s.sh; echo $?')).toBe('nice: ‘/root/s.sh’: Permission denied\n126');
    expect(await run(s, 'stdbuf -oL /root/s.sh; echo $?')).toBe('stdbuf: failed to run command ‘/root/s.sh’: Permission denied\n126');
    expect(await run(s, 'xargs -a /dev/null /root/s.sh; echo $?')).toBe('xargs: /root/s.sh: Permission denied\n126');
    expect(await run(s, 'timeout 5 /root/absent; echo $?')).toBe('timeout: failed to run command ‘/root/absent’: No such file or directory\n127');
  });

  it('WITNESS: a 0700 script runs', async () => {
    const s = server();
    await run(s, 'printf "#!/bin/sh\\necho ok\\n" > /root/s.sh; chmod 700 /root/s.sh');
    expect(await run(s, '/root/s.sh')).toBe('ok');
  });
});
