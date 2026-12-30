/**
 * Probe: what happens when a file is executed is decided by the kernel's
 * `#!` loader, then reported by the program that called execve.
 *
 * Sources, read at the versions jammy ships or the closest reachable:
 * fs/binfmt_script.c of Linux v5.15 (load_script, then open_exec on the
 * interpreter: missing → ENOENT, a path component that is a file → ENOTDIR,
 * not a regular file or no execute bit → EACCES, no `#!` → ENOEXEC);
 * bash 5.1 (sources.debian.org 5.1-2+deb11u1) execute_cmd.c shell_execve
 * (`%s: %s: bad interpreter` through sys_error, so without a line number,
 * with a trailing CR shown as ^M; ENOEXEC with a NUL before the first
 * newline of a 128-byte sample → `%s: cannot execute binary file: %s`
 * through internal_error, so with the line number in a script; status 126),
 * shell.c open_shell_script (`bash FILE` samples 80 bytes and reports
 * `%s: cannot execute binary file` under the name of the file); error.c
 * error_prolog / get_name_for_error; debianutils 5.7 run-parts.c (execv
 * without a shell fallback, `failed to exec %s: %s`, child exit 1).
 *
 * Measured before the fix: every file whose interpreter was missing, not
 * executable or reached through a file ran as a bash script with status 0;
 * a file of NUL bytes ran as bash and answered 127 `command not found`;
 * run-parts ran a part without `#!` as bash.
 *
 * 14 cases; 9 fall on the base. Pass either way: the WITNESS (a `#!/bin/sh`
 * script runs), the ENOEXEC fallback of bash for a text file without `#!`
 * and for an empty interpreter (bash runs both as shell scripts, which the
 * simulator already did), run-parts running a `#!/bin/sh` part, and
 * run-parts refusing a part of NUL bytes (closed by the previous commit,
 * kept here as non-regression since it now goes through the same verdict).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { MACAddress, resetCounters } from '@/network/core/types';
import { Logger } from '@/network/core/Logger';

const NULS = 'dd if=/dev/zero of=/tmp/nuls bs=1 count=10 2>/dev/null; chmod +x /tmp/nuls';

describe('exec refusals follow binfmt_script and bash 5.1', () => {
  let host: LinuxServer;

  beforeEach(() => {
    resetCounters();
    MACAddress.resetCounter();
    Logger.reset();
    host = new LinuxServer('linux-server', 'EXEC');
  });

  const script = async (path: string, text: string): Promise<void> => {
    await host.executeCommand(`printf '${text}' > ${path}; chmod +x ${path}`);
  };

  it('WITNESS: a #!/bin/sh script runs', async () => {
    await script('/tmp/ok', '#!/bin/sh\\necho ran\\n');
    expect(await host.executeCommand('/tmp/ok; echo "rc=$?"')).toBe('ran\nrc=0');
  });

  it('a text file without #! falls back to the shell, as bash does on ENOEXEC', async () => {
    await script('/tmp/plain', 'echo plain\\n');
    expect(await host.executeCommand('/tmp/plain; echo "rc=$?"')).toBe('plain\nrc=0');
  });

  it('#! with no interpreter is ENOEXEC too, so bash runs it', async () => {
    await script('/tmp/bare', '#!\\necho bare\\n');
    expect(await host.executeCommand('/tmp/bare; echo "rc=$?"')).toBe('bare\nrc=0');
  });

  it('a missing interpreter is a bad interpreter, status 126', async () => {
    await script('/tmp/missing', '#!/nonexistent\\necho ran\\n');
    expect(await host.executeCommand('/tmp/missing; echo "rc=$?"'))
      .toBe('-bash: /tmp/missing: /nonexistent: bad interpreter: No such file or directory\nrc=126');
  });

  it('a CRLF script names /bin/bash^M', async () => {
    await script('/tmp/crlf', '#!/bin/bash\\r\\necho crlf\\r\\n');
    expect(await host.executeCommand('/tmp/crlf; echo "rc=$?"'))
      .toBe('-bash: /tmp/crlf: /bin/bash^M: bad interpreter: No such file or directory\nrc=126');
  });

  it('an interpreter without an execute bit is refused with EACCES, even for root', async () => {
    await script('/tmp/passwd', '#!/etc/passwd\\necho ran\\n');
    expect(await host.executeCommand('whoami; /tmp/passwd; echo "rc=$?"'))
      .toBe('root\n-bash: /tmp/passwd: /etc/passwd: bad interpreter: Permission denied\nrc=126');
  });

  it('an interpreter reached through a file is ENOTDIR', async () => {
    await script('/tmp/notdir', '#!/etc/passwd/sh\\necho ran\\n');
    expect(await host.executeCommand('/tmp/notdir; echo "rc=$?"'))
      .toBe('-bash: /tmp/notdir: /etc/passwd/sh: bad interpreter: Not a directory\nrc=126');
  });

  it('a file of NUL bytes cannot be executed as a binary', async () => {
    await host.executeCommand(NULS);
    expect(await host.executeCommand('/tmp/nuls; echo "rc=$?"'))
      .toBe('-bash: /tmp/nuls: cannot execute binary file: Exec format error\nrc=126');
  });

  it('in a script, the bad interpreter has no line number and the binary file has one', async () => {
    await host.executeCommand(NULS);
    await script('/tmp/missing', '#!/nonexistent\\necho ran\\n');
    await host.executeCommand("printf 'echo start\\n/tmp/missing\\n/tmp/nuls\\n' > /tmp/caller.sh");
    expect(await host.executeCommand('bash /tmp/caller.sh; echo "rc=$?"')).toBe([
      'start',
      '/tmp/caller.sh: /tmp/missing: /nonexistent: bad interpreter: No such file or directory',
      '/tmp/caller.sh: line 3: /tmp/nuls: cannot execute binary file: Exec format error',
      'rc=126',
    ].join('\n'));
  });

  it('bash FILE on a binary file reports it under the file name', async () => {
    await host.executeCommand(NULS);
    expect(await host.executeCommand('bash /tmp/nuls; echo "rc=$?"'))
      .toBe('/tmp/nuls: /tmp/nuls: cannot execute binary file\nrc=126');
  });

  it('run-parts runs a #!/bin/sh part', async () => {
    await host.executeCommand('mkdir /tmp/parts');
    await script('/tmp/parts/10-ok', '#!/bin/sh\\necho part\\n');
    expect(await host.executeCommand('run-parts /tmp/parts; echo "rc=$?"')).toBe('part\nrc=0');
  });

  it('run-parts does not fall back to the shell for a part without #!', async () => {
    await host.executeCommand('mkdir /tmp/parts');
    await script('/tmp/parts/10-plain', 'echo plain\\n');
    expect(await host.executeCommand('run-parts /tmp/parts; echo "rc=$?"')).toBe([
      'run-parts: failed to exec /tmp/parts/10-plain: Exec format error',
      'run-parts: /tmp/parts/10-plain exited with return code 1',
      'rc=1',
    ].join('\n'));
  });

  it('run-parts reports the errno of a missing interpreter', async () => {
    await host.executeCommand('mkdir /tmp/parts');
    await script('/tmp/parts/10-missing', '#!/nonexistent\\necho ran\\n');
    expect(await host.executeCommand('run-parts /tmp/parts; echo "rc=$?"')).toBe([
      'run-parts: failed to exec /tmp/parts/10-missing: No such file or directory',
      'run-parts: /tmp/parts/10-missing exited with return code 1',
      'rc=1',
    ].join('\n'));
  });

  it('run-parts reports a part of NUL bytes with ENOEXEC', async () => {
    await host.executeCommand('mkdir /tmp/parts; dd if=/dev/zero of=/tmp/parts/10-nuls bs=1 count=10 2>/dev/null; chmod +x /tmp/parts/10-nuls');
    expect(await host.executeCommand('run-parts /tmp/parts; echo "rc=$?"')).toBe([
      'run-parts: failed to exec /tmp/parts/10-nuls: Exec format error',
      'run-parts: /tmp/parts/10-nuls exited with return code 1',
      'rc=1',
    ].join('\n'));
  });
});
