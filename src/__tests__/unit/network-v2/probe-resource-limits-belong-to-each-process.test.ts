/**
 * Resource limits are held by each process, copied at fork, set through one
 * port, and read by ulimit, prlimit, /proc/<pid>/limits and systemctl show.
 *
 * Authorities: bash 5.2.21 (builtins/ulimit.def), dash 0.5.11 (miscbltin.c),
 * util-linux v2.37.2 (sys-utils/prlimit.c, misc-utils/lslocks.c,
 * libsmartcols/src/print.c and calculate.c, lib/strutils.c), systemd v249
 * (src/basic/rlimit-util.c, src/core/execute.c), Linux v5.15 (kernel/sys.c,
 * kernel/sched/core.c, fs/proc/base.c). The bash, dash, prlimit and lslocks
 * lines were recorded from the real programs, run as uid 1000.
 *
 * Discrimination: on the parent tree (ea1cac863) 34 of the 37 cases fall. Three
 * pass on both sides: the lab witness, `ulimit -n 7 8` and `ulimit -c 0 -n`,
 * which were already right (non-regression).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'SRV');
  server.powerOn();
  await server.executeCommand('id eve || useradd -m -s /bin/bash eve');
});

const run = (line: string): Promise<string> => server.executeCommand(line);
const asEve = (line: string): Promise<string> => run(`su eve -c ${JSON.stringify(line).replace(/\$/g, '\\$')}`);

describe('the lab itself is sound', () => {
  it('a shell starts with the usual soft limit', async () => {
    expect(await run('ulimit -n; systemctl is-active rsyslog')).toBe('1024\nactive');
  });
});

describe('ulimit follows ulimit.def', () => {
  it.each([
    ['ulimit -c 5; ulimit -Hc', '5'],
    ['ulimit -Hn', '1048576'],
    ['ulimit -n 20; ulimit -n 30', 'bash: line 1: ulimit: open files: cannot modify limit: Operation not permitted'],
    ['ulimit -S -n 99999999', 'bash: line 1: ulimit: open files: cannot modify limit: Invalid argument'],
    ['ulimit -p 3', 'bash: line 1: ulimit: pipe size: cannot modify limit: Invalid argument'],
    ['ulimit -Sn unlimited; ulimit -n', '1048576'],
    ['ulimit -n 7 8; ulimit -n', '7'],
    ['ulimit -c 0 -n', 'open files                          (-n) 1024'],
    ['ulimit -l', '65536'],
  ])('%s', async (line, recorded) => {
    expect(await asEve(line)).toBe(recorded);
  });

  it('dash words its refusal with the errno', async () => {
    expect(await asEve("sh -c 'ulimit -n 20; ulimit -n 30'")).toBe('sh: 1: ulimit: error setting limit (Operation not permitted)');
  });
});

describe('a limit belongs to one process and its children', () => {
  it('a subshell and a child shell keep their change to themselves', async () => {
    expect(await run('(ulimit -n 60; ulimit -n); ulimit -n')).toBe('60\n1024');
    expect(await run("bash -c 'ulimit -n 50; bash -c \"ulimit -n\"'; ulimit -n")).toBe('50\n1024');
  });

  it('a background job inherits the limits of the shell that forked it', async () => {
    await run('ulimit -Sn 77; sleep 100 &');
    expect(await run('grep "open files" /proc/$!/limits')).toBe('Max open files            77                   1048576              files     ');
  });

  it('sg runs its shell under the limits of its caller, and gives none back', async () => {
    expect(await run("ulimit -Sn 77; sg adm -c 'ulimit -n; ulimit -Sn 50; ulimit -n'; ulimit -n")).toBe('77\n50\n77');
  });

  it('pam_limits gives a session its limits and leaves the caller alone', async () => {
    await run("echo 'eve hard nofile 4096' >> /etc/security/limits.conf; echo 'eve soft nproc 77' >> /etc/security/limits.conf");
    expect(await run("su - eve -c 'ulimit -n; ulimit -Hn; ulimit -u'; ulimit -Hn")).toBe('1024\n4096\n77\n1048576');
  });
});

describe('the open files limit decides', () => {
  it('a redirection cannot name a descriptor beyond it', async () => {
    await run("printf 'ulimit -n 10\\necho a 9>/tmp/q; echo $?\\necho b 10>/tmp/q; echo $?\\nexec {v}>/tmp/q; echo $? v=$v\\nulimit -n 3\\necho x > /tmp/q; echo $?\\n' > /tmp/r.sh");
    expect(await run('bash /tmp/r.sh')).toBe([
      'a', '0', '/tmp/r.sh: line 3: 10: Bad file descriptor', '1',
      '/tmp/r.sh: redirection error: cannot duplicate fd: Invalid argument', '/tmp/r.sh: line 4: /tmp/q: Invalid argument', '1 v=',
      '/tmp/r.sh: line 6: /tmp/q: Too many open files', '1',
    ].join('\n'));
  });
});

describe('prlimit', () => {
  it('prints the table of the real program', async () => {
    expect((await run('prlimit')).split('\n').slice(0, 3)).toEqual([
      'RESOURCE   DESCRIPTION                             SOFT      HARD UNITS',
      'AS         address space limit                unlimited unlimited bytes',
      'CORE       max core file size                         0 unlimited bytes',
    ]);
    expect(await run('prlimit --nice --rtprio')).toBe([
      'RESOURCE DESCRIPTION                    SOFT HARD UNITS',
      'NICE     max nice prio allowed to raise    0    0 ',
      'RTPRIO   max real-time priority            0    0 ',
    ].join('\n'));
  });

  it('changes another process, which ulimit then reads', async () => {
    expect(await run('prlimit --pid $$ --nofile=100:200 --verbose')).toMatch(/^New NOFILE limit for pid \d+: <100:200>$/);
    expect(await run('ulimit -n; ulimit -Hn')).toBe('100\n200');
  });

  it('gives its limits to the command it runs', async () => {
    expect(await run("prlimit -n=30:50 bash -c 'ulimit -n; ulimit -Hn'; ulimit -n")).toBe('30\n50\n1024');
  });

  it.each([
    ['prlimit --raw -o SOFT,DESCRIPTION,units --nice', 'SOFT DESCRIPTION UNITS\n0 max\\x20nice\\x20prio\\x20allowed\\x20to\\x20raise '],
    ['prlimit --nofile=50:40 true', 'prlimit: the soft limit NOFILE cannot exceed the hard limit'],
    ['prlimit --nofile=x', 'prlimit: failed to parse NOFILE limit'],
    ['prlimit -o foo,SOFT', 'prlimit: unknown column: foo,SOFT'],
    ['prlimit -p 999999 --core', 'prlimit: failed to get the CORE resource limit: No such process'],
    ['prlimit -p 1 true', 'prlimit: options --pid and COMMAND are mutually exclusive'],
    ['prlimit --core nosuch', 'RESOURCE DESCRIPTION        SOFT      HARD UNITS\nCORE     max core file size    0 unlimited bytes\nprlimit: failed to execute nosuch: No such file or directory'],
  ])('%s', async (line, recorded) => {
    expect(await run(line)).toBe(recorded);
  });

  it('refuses a process of another user', async () => {
    expect(await asEve('prlimit --pid 1 --core')).toBe('prlimit: failed to get the CORE resource limit: Operation not permitted');
  });
});

describe('Limit*= directives of a unit', () => {
  const start = async (...directives: string[]): Promise<void> => {
    await run(`printf '%s\\n' '[Service]' ${directives.map((line) => `'${line}'`).join(' ')} 'ExecStart=/bin/sleep 1000' > /etc/systemd/system/lim.service; systemctl daemon-reload; systemctl start lim`);
  };
  const limit = async (label: string): Promise<string[]> =>
    (await run(`grep "${label}" /proc/$(systemctl show -p MainPID --value lim)/limits`)).slice(label.length).trim().split(/\s+/).slice(0, 2);

  it('reach the process, soft and hard', async () => {
    await start('LimitNOFILE=100:2000', 'LimitCORE=1M', 'LimitNICE=-5', 'LimitCPU=1min 200ms', 'LimitRTTIME=2ms');
    expect(await limit('Max open files')).toEqual(['100', '2000']);
    expect(await limit('Max core file size')).toEqual(['1048576', '1048576']);
    expect(await limit('Max nice priority')).toEqual(['25', '25']);
    expect(await limit('Max cpu time')).toEqual(['61', '61']);
    expect(await limit('Max realtime timeout')).toEqual(['2000', '2000']);
    expect(await run('systemctl show lim -p LimitNOFILE -p LimitNOFILESoft')).toBe('LimitNOFILE=2000\nLimitNOFILESoft=100');
  });

  it.each(['LimitNOFILE=200:100', 'LimitNOFILE=1:2:3', 'LimitNOFILE=abc'])('%s is ignored', async (directive) => {
    await start(directive);
    expect(await limit('Max open files')).toEqual(['1024', '524288']);
  });
});

describe('the nice and rtprio limits decide', () => {
  it('an unprivileged process lowers its niceness down to 20 - limit', async () => {
    await run("echo 'eve - nice -5' >> /etc/security/limits.conf; echo 'eve - rtprio 10' >> /etc/security/limits.conf");
    expect(await run("su - eve -c 'nice -n -5 nice; chrt -f 10 chrt -p 0 2>&1 | head -1; chrt -f 11 true'")).toContain('-5\n');
    expect(await run("su - eve -c 'nice -n -6 nice'")).toBe('nice: cannot set niceness: Permission denied\n0');
    expect(await run("su - eve -c 'chrt -f 10 true; echo $?'")).toBe('0');
    expect(await run("su - eve -c 'chrt -f 11 true; echo $?'")).toBe("chrt: failed to set pid 0's policy: Operation not permitted\n1");
  });

  it('without a limit it may not', async () => {
    expect(await asEve('nice -n -1 nice')).toBe('nice: cannot set niceness: Permission denied\n0');
  });
});

describe('lslocks', () => {
  it('names the holder, the lock and its file', async () => {
    await run('echo hello > /tmp/lk; flock /tmp/lk sleep 50 &');
    const pid = await run('echo $!');
    expect(await run('lslocks')).toBe([
      `COMMAND ${'PID'.padStart(Math.max(3, pid.length))}  TYPE SIZE MODE  M START END PATH`,
      `flock   ${pid.padStart(3)} FLOCK   6B WRITE 0     0   0 /tmp/lk`,
    ].join('\n'));
    expect(await run('lslocks -b -n -r')).toBe(`flock ${pid} FLOCK 6 WRITE 0 0 0 /tmp/lk`);
    expect(JSON.parse(await run('lslocks -J -b'))).toEqual({
      locks: [{ command: 'flock', pid: Number(pid), type: 'FLOCK', size: 6, mode: 'WRITE', m: false, start: 0, end: 0, path: '/tmp/lk' }],
    });
  });

  it('shows the mount point to who may not read the descriptors', async () => {
    await run('flock /tmp/lk sleep 50 &');
    expect(await asEve('lslocks -n -o PATH; lslocks -i')).toBe('/...');
  });

  it('prints an empty table as JSON and refuses --json with --raw', async () => {
    await run('flock /tmp/lk sleep 50 &');
    expect(await run('lslocks -J -p 9999')).toBe('{\n   "locks": [\n\n   ]\n}');
    expect(await run('lslocks -J -r')).toBe('lslocks: mutually exclusive arguments: --json --raw');
  });
});

describe('one number for one disk', () => {
  it('lsblk, stat and mountinfo agree', async () => {
    expect(await run('lsblk -n -r -o NAME,MAJ:MIN')).toContain('sda1 8:1');
    expect(await run('stat -c %D /')).toBe('801');
    expect(await run('head -1 /proc/self/mountinfo')).toContain(' 8:1 / / ');
  });
});

describe('/proc/<pid>/fd', () => {
  it('follows the files rsyslogd opens after it started', async () => {
    await run('ls /proc/$(pidof rsyslogd)/fd');
    await run('logger -t essai line');
    expect(await run('ls -l /proc/$(pidof rsyslogd)/fd')).toContain('/var/log/syslog');
  });
});
