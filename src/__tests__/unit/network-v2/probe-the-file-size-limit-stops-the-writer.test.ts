/*
 * Probe: `ulimit -f` stops the process that writes past it.
 *
 * Authority: recorded from bash 5.2.21, coreutils 9.4 and util-linux 2.39 run as uid 1000 (`ulimit -f 1`, one block of 1024 bytes):
 * the writer keeps the first 1024 bytes and dies of SIGXFSZ (status 153); with SIGXFSZ ignored the write fails with EFBIG; a builtin
 * writes for the shell itself, which dies or runs its trap. `cp` keeps the wording of coreutils 8.32, "error writing", where 9.4 says
 * "error copying". Before the change every command wrote its whole output and answered 0.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = (line: string): Promise<string> => server.executeCommand(line);
const limited = (script: string, prelude = ''): Promise<string> => run(`cd /tmp && bash -c '${prelude}ulimit -f 1; ${script}'; echo "=> $?"; stat -c "%s %n" /tmp/f*`);
const IGNORED = 'trap "" XFSZ; ';

beforeEach(() => {
  server = new LinuxServer('linux-server', 'SRV');
  server.powerOn();
});

describe('a program past the limit is killed by SIGXFSZ', () => {
  it.each([
    ['its standard output', 'head -c 5000 /dev/zero > f1', 1024],
    ['seq', 'seq 1 1000 > f1', 1024],
    ['dd', 'dd if=/dev/zero of=f1 bs=512 count=5', 1024],
    ['truncate', 'truncate -s 5000 f1', 0],
    ['fallocate', 'fallocate -l 5000 f1', 0],
    ['an append', '/bin/echo $(seq 1 400) >> f1', 1024],
  ])('%s', async (_what, command, size) => {
    const lines = (await limited(`${command}; echo rc=$?`)).trim().split('\n');
    expect(lines[0]).toMatch(/^bash: line 1: +\d+ File size limit exceeded/);
    expect(lines[0].endsWith(command.replace('$(seq 1 400)', '$(seq 1 400)'))).toBe(true);
    expect(lines.slice(1)).toEqual(['rc=153', '=> 0', `${size} /tmp/f1`]);
  });

  it('cp', async () => {
    expect(await limited('cp f0 f1; echo rc=$?', 'head -c 5000 /dev/zero > f0; ')).toMatch(/File size limit exceededcp f0 f1\nrc=153\n=> 0\n5000 \/tmp\/f0\n1024 \/tmp\/f1/);
  });

  it('tee, in the middle of a pipeline', async () => {
    expect((await limited('seq 1 1000 | tee f1 | tail -1; echo rc=${PIPESTATUS[*]}')).trim()).toBe('1000\nrc=0 153 0\n=> 0\n1024 /tmp/f1');
  });
});

describe('with SIGXFSZ ignored the write fails', () => {
  it.each([
    ['head', 'head -c 5000 /dev/zero > f1', "head: error writing 'standard output': File too large", 1024],
    ['seq', 'seq 1 1000 > f1', 'seq: write error: File too large', 1024],
    ['tee', 'seq 1 1000 | tee f1 > /dev/null', 'tee: f1: File too large', 1024],
    ['truncate', 'truncate -s 5000 f1', "truncate: failed to truncate 'f1' at 5000 bytes: File too large", 0],
    ['fallocate', 'fallocate -l 5000 f1', 'fallocate: fallocate failed: File too large', 0],
  ])('%s', async (_name, command, message, size) => {
    expect((await limited(`${command}; echo rc=$?`, IGNORED)).trim()).toBe(`${message}\nrc=1\n=> 0\n${size} /tmp/f1`);
  });

  it('cp', async () => {
    expect(await limited('cp f0 f1; echo rc=$?', `head -c 5000 /dev/zero > f0; ${IGNORED}`)).toMatch(/^cp: error writing 'f1': File too large\nrc=1\n/);
  });
});

describe('neighbouring behaviours measured in the same shell', () => {
  it('dd counts what fitted', async () => {
    expect(await limited('dd if=/dev/zero of=f1 bs=512 count=5; echo rc=$?', IGNORED))
      .toMatch(/^dd: error writing 'f1': File too large\n3\+0 records in\n2\+0 records out\n1024 bytes \(1\.0 kB, 1\.0 KiB\) copied.*\nrc=1\n/);
  });

  it('a subshell keeps an ignored signal ignored', async () => {
    expect((await run(`bash -c 'trap "" INT; (trap)'`)).trim()).toBe("trap -- '' SIGINT");
  });

  it('fallocate complains on its standard error', async () => {
    expect(await run('fallocate -l 0x /tmp/f1 2>/dev/null')).toBe('');
  });
});

describe('a builtin writes for the shell', () => {
  const FULL = 'head -c 1024 /dev/zero > f1; ';

  it('the shell dies', async () => {
    expect((await limited('echo x >> f1; echo rc=$?', FULL)).trim()).toMatch(/=> 153\n1024 \/tmp\/f1$/);
    expect(await limited('echo x >> f1; echo rc=$?', FULL)).not.toContain('rc=');
  });

  it('or runs its trap', async () => {
    expect((await limited('echo x >> f1; echo rc=$?', `trap "echo caught" XFSZ; ${FULL}`)).trim())
      .toBe('bash: line 1: echo: write error: File too large\ncaught\nrc=1\n=> 0\n1024 /tmp/f1');
  });
});

describe('what the limit does not touch', () => {
  it('a file that stays below it', async () => {
    expect((await limited('echo hi > f1; echo rc=$?')).trim()).toBe('rc=0\n=> 0\n3 /tmp/f1');
  });

  it('the log that rsyslogd writes for logger', async () => {
    await run(`bash -c 'ulimit -f 0; logger under-the-limit'`);
    expect(await run('tail -n 1 /var/log/syslog')).toContain('under-the-limit');
  });
});
