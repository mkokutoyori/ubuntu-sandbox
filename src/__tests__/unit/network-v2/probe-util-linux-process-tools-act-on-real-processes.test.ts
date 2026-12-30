/**
 * Probe : flock, setsid, choom, nice, renice, chrt, ionice et taskset agissent sur le processus qu'ils nomment.
 *
 * Autorite : util-linux v2.37.2 (sys-utils/flock.c, setsid.c, choom.c, renice.c, ionice.c ; schedutils/chrt.c, taskset.c),
 * coreutils v8.32 (src/nice.c), Linux v5.15 (kernel/sched/core.c, block/ioprio.c, mm/oom_kill.c, fs/proc/base.c, fs/locks.c),
 * systemd v249.11 (src/core/execute.c, load-fragment.c).
 *
 * Mesure avant : setsid et choom n'existaient pas ; un verrou de flock n'etait ni dans /proc/locks, ni rendu a la mort de son detenteur,
 * ni garde par l'enfant en arriere-plan qui en herite ; `ionice -c3 cmd`, `taskset 1 cmd` et `chrt -f 50 cmd` ne lancaient pas
 * leur commande sous l'attribut demande ; les directives Nice=, OOMScoreAdjust=, CPUAffinity=, IOScheduling*= et CPUScheduling*=
 * d'une unite etaient affichees par `systemctl show` et jamais appliquees ; un enfant n'heritait pas les descripteurs >= 3 de son
 * shell ; `$!` etait vide dans un sous-shell et fuyait vers un autre bash ; /proc/<pid> d'un processus ne sur la meme ligne
 * n'existait pas encore.
 *
 * Discrimination : sur le parent (c4660a4ab), 27 des 37 cas tombent. Dix passent des deux cotes : « the lab itself is sound », temoin du
 * labo, et neuf non-regressions que l'ancien flock ou le noyau simule donnait deja (la commande reseau derriere flock, les quatre refus
 * de flock, le partage entre lecteurs, l'attente bornee, le script d'une unite, /dev/shm avec /run/lock et threads-max).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = (line: string): Promise<string> => server.executeCommand(line);

beforeEach(() => {
  server = new LinuxServer('linux-server', 'SRV');
  server.powerOn();
});

it('the lab itself is sound', async () => {
  expect(await run('nice; nproc; sleep 9 & kill -0 $! && echo alive')).toContain('alive');
  expect(await run('systemctl is-active cron')).toBe('active');
});

describe('a wrapper changes itself and becomes its command', () => {
  it('ionice, taskset and chrt pass their attribute on', async () => {
    expect(await run("ionice -c3 bash -c 'ionice -p $$'")).toBe('idle');
    expect(await run('taskset -c 0 nproc')).toBe('1');
    expect(await run("chrt -f 50 bash -c 'chrt -p $$' | tail -1 | cut -d: -f2")).toBe(' 50');
    expect(await run('nice -n 3 nice -n 4 nice')).toBe('7');
  });

  it('leaves the shell that typed it untouched', async () => {
    await run('chrt -f 50 taskset 1 ionice -c1 nice true');
    expect(await run('ionice; nice; nproc')).toBe('best-effort: prio 4\n0\n2');
  });

  it('keeps the streams of the command', async () => {
    expect(await run("printf 'a\\nb\\n' | ionice -c3 taskset 1 nice wc -l")).toBe('2');
  });

  it('works in front of a network command', async () => {
    expect(await run('ionice -c3 ping -c1 127.0.0.1 | tail -2 | head -1')).toContain('1 packets transmitted, 1 received');
    expect(await run('flock /tmp/p ping -c1 127.0.0.1 | tail -2 | head -1')).toContain('1 packets transmitted, 1 received');
  });

  it('is replaced, in the process table, by the command of a background job', async () => {
    await run('taskset -c 1 nice -n 4 ionice -c3 sleep 100 &');
    expect(await run('ps -o ni,args --no-headers -p $!; ionice -p $!; taskset -pc $! | cut -d: -f2')).toBe('  4 sleep 100\nidle\n 1');
  });
});

describe('refusals carry the words of util-linux and the errors of the kernel', () => {
  it.each([
    ['ionice -c 9 true; echo $?', 'ionice: unknown prio class 9\nionice: ioprio_set failed: Invalid argument\n1'],
    ['ionice -c1 -n9 true; echo $?', 'ionice: ioprio_set failed: Invalid argument\n1'],
    ['chrt 200 true; echo $?', 'chrt: unsupported priority value for the policy: 200: see --max for valid range\n1'],
    ['taskset; echo $?', "taskset: bad usage\nTry 'taskset --help' for more information.\n1"],
    ['ionice -c3 nosuch; echo $?', 'ionice: failed to execute nosuch: No such file or directory\n127'],
    ['sudo -u nobody chrt -f 5 true; echo $?', "chrt: failed to set pid 0's policy: Operation not permitted\n1"],
    ['sudo -u nobody ionice -c1 true; echo $?', 'ionice: ioprio_set failed: Operation not permitted\n1'],
    ['sudo -u nobody choom -n -5 true; echo $?', 'choom: failed to set score adjust value: Permission denied\n1'],
    ['flock; echo $?', "flock: not enough arguments\nTry 'flock --help' for more information.\n64"],
    ['flock 7; echo $?', 'flock: 7: Bad file descriptor\n65'],
    ['flock /no/x true; echo $?', 'flock: cannot open lock file /no/x: No such file or directory\n66'],
    ['flock /tmp/l nosuch; echo $?', 'flock: failed to execute nosuch: No such file or directory\n69'],
  ])('%s', async (line, answer) => {
    expect(await run(line)).toBe(answer);
  });
});

describe('flock holds a lock for as long as its description is open', () => {
  it('refuses a second taker, then waits for the first one to end', async () => {
    await run('flock /tmp/l sleep 20 &');
    expect(await run('flock -n /tmp/l echo no; echo $?')).toBe('1');
    expect(await run('cat /proc/locks')).toMatch(/^1: FLOCK {2}ADVISORY {2}WRITE \d+ 08:01:\d+ 0 EOF$/);
    const before = Number(await run('date +%s'));
    expect(await run('flock /tmp/l echo mine')).toContain('mine');
    expect(Number(await run('date +%s')) - before).toBeGreaterThanOrEqual(19);
  });

  it('shares between readers and not with a writer', async () => {
    await run('flock -s /tmp/l sleep 20 &');
    expect(await run('flock -s -n /tmp/l echo reader; flock -n /tmp/l echo writer; echo $?')).toBe('reader\n1');
  });

  it('serves the script that must run once', async () => {
    await run("printf '#!/bin/bash\\nexec 200>/tmp/b.lock\\nflock -n 200 || { echo busy; exit 1; }\\necho working\\nsleep 20\\n' > /tmp/b.sh; chmod +x /tmp/b.sh");
    await run('/tmp/b.sh > /dev/null &');
    expect(await run('/tmp/b.sh; echo $?')).toContain('busy\n1');
    await run('sleep 21');
    expect(await run('/tmp/b.sh')).toBe('working');
  });

  it('serves the subshell form of flock(1)', async () => {
    expect(await run('( flock -n 9 || exit 1; echo in; flock -n /tmp/k echo no ) 9>/tmp/k; flock -n /tmp/k echo free')).toBe('in\nfree');
  });

  it('is released by closing the descriptor or killing the holder', async () => {
    expect(await run('exec 9>/tmp/k; flock 9; flock -n /tmp/k echo no; exec 9>&-; flock -n /tmp/k echo free')).toBe('free');
    await run('flock /tmp/w sleep 500 &');
    expect(await run('kill $!; flock -n /tmp/w echo free')).toMatch(/^free/);
  });

  it('gives up after its patience, and says so when asked', async () => {
    await run('flock /tmp/l sleep 100 &');
    const before = Number(await run('date +%s'));
    expect(await run('flock -w 5 -E 9 --verbose /tmp/l echo no; echo $?')).toBe('flock: timeout while waiting to get lock\n9');
    expect(Number(await run('date +%s')) - before).toBe(5);
    expect(await run('flock -w 0 --verbose /tmp/l echo no; echo $?')).toBe('flock: failed to get lock\n1');
  });

  it('serves the script of a unit, which inherits nothing from the shell of its operator', async () => {
    await run("printf '#!/bin/sh\\nexec 3>/tmp/u\\nflock 3 && echo held\\nflock -n 9 || echo nothing on 9\\nsleep 20\\n' > /root/u.sh; chmod +x /root/u.sh");
    await run("printf '[Service]\\nExecStart=/root/u.sh\\n' > /etc/systemd/system/u.service; systemctl daemon-reload");
    await run('exec 9>/tmp/operator; systemctl start u');
    expect(await run('journalctl -u u -t u.sh -o cat --no-pager')).toBe('held\nflock: 9: Bad file descriptor\nnothing on 9');
    expect(await run('flock -n /tmp/u echo no; echo $?')).toBe('1');
    await run('systemctl stop u');
    expect(await run('flock -n /tmp/u echo free')).toBe('free');
  });

  it('stays with the background child that inherited it, unless the child closed it', async () => {
    expect(await run("bash -c 'exec 9>/tmp/j; flock 9; sleep 30 &'; flock -n /tmp/j echo no; echo $?")).toBe('1');
    await run('sleep 31');
    expect(await run('flock -n /tmp/j echo free')).toBe('free');
    expect(await run("bash -c 'exec 9>/tmp/j; flock 9; sleep 30 9>&- &'; flock -n /tmp/j echo free")).toBe('free');
  });
});

describe('a child inherits the descriptors of its shell', () => {
  it('writes and reads through them at the shared position', async () => {
    expect(await run("exec 3>/tmp/o; bash -c 'echo child >&3'; echo parent >&3; exec 3>&-; cat /tmp/o")).toBe('child\nparent');
    expect(await run("printf 'l1\\nl2\\nl3\\n' > /tmp/i; exec 4</tmp/i; read -u4 a; bash -c 'read -u4 b; echo c:$b'; read -u4 c; echo $a $c; exec 4<&-")).toBe('c:l2\nl1 l3');
  });
});

describe('$! belongs to the shell that started the job', () => {
  it('is known in its subshells and pipelines, and empty in another shell', async () => {
    await run('sleep 100 &');
    expect(await run("p=$!; test $(echo $!) = $p && echo same; test $(echo $! | cat) = $p && echo same; bash -c 'echo [$!]'")).toBe('same\nsame\n[]');
  });
});

describe('setsid', () => {
  it('puts its command in a session of its own without a terminal', async () => {
    expect(await run("setsid bash -c 'ps -o ppid,sid,tty --no-headers -p $$ | sed s/$$/PID/g'")).toMatch(/^ +1 +PID \?$/);
    expect(await run("setsid -w bash -c 'exit 3'; echo $?")).toBe('3');
  });

  it('leaves its command running after the line, until it ends', async () => {
    await run('setsid sleep 50');
    expect(await run('ps -eo ppid,tty,comm --no-headers | grep sleep')).toMatch(/^ +1 \? +sleep$/);
    await run('sleep 60');
    expect(await run('ps -eo comm | grep -c sleep')).toBe('0');
  });
});

describe('the kernel files', () => {
  it('choom and oom_score_adj are one value', async () => {
    expect(await run("choom -n 500 -- bash -c 'cat /proc/$$/oom_score_adj; echo 300 > /proc/$$/oom_score_adj; choom -p $$ | tail -1 | cut -d: -f2'")).toBe('500\n 300');
  });

  it('a process born on the line has its directory at once', async () => {
    expect(await run('systemctl restart cron; cat /proc/$(systemctl show -P MainPID cron)/comm')).toBe('cron');
  });

  it('/dev/shm, /run/lock and threads-max are there', async () => {
    expect(await run('stat -c "%a %n" /dev/shm /run/lock; cat /proc/sys/kernel/threads-max; sysctl -n kernel.threads-max')).toMatch(/^1777 \/dev\/shm\n1777 \/run\/lock\n(\d+)\n\1$/);
  });
});

describe('a unit is scheduled as its file says', () => {
  const unit = (lines: string): string => `printf '[Service]\\n${lines}ExecStart=/bin/sleep 500\\n' > /etc/systemd/system/w.service; systemctl daemon-reload; systemctl start w`;

  it('applies every directive to the main process', async () => {
    await run(unit('Nice=7\\nOOMScoreAdjust=-300\\nCPUAffinity=1\\nIOSchedulingClass=idle\\nCPUSchedulingPolicy=batch\\n'));
    expect(await run('P=$(systemctl show -P MainPID w); ps -o ni,cls --no-headers -p $P; ionice -p $P; taskset -pc $P | cut -d: -f2; cat /proc/$P/oom_score_adj')).toBe('  7   B\nidle\n 1\n-300');
  });

  it('fails at step CPUAFFINITY when no such processor exists', async () => {
    await run(unit('CPUAffinity=9\\n'));
    await run('sleep 1');
    expect(await run('systemctl show w -p ExecMainStatus --value; journalctl -u w -o cat --no-pager | grep -c "Failed to set up CPU affinity: Invalid argument"')).toBe('215\n1');
  });

  it('ignores a value out of range, and shows what it applies', async () => {
    await run(unit('Nice=5\\nNice=99\\nCPUSchedulingPolicy=rr\\n'));
    expect(await run('systemctl show w -p Nice -p CPUSchedulingPriority --value')).toBe('5\n1');
  });

  it('schedules a shipped daemon too', async () => {
    await run("mkdir -p /etc/systemd/system/cron.service.d; printf '[Service]\\nNice=5\\n' > /etc/systemd/system/cron.service.d/o.conf; systemctl daemon-reload; systemctl restart cron");
    expect(await run('ps -o ni,comm --no-headers -p $(systemctl show -P MainPID cron)')).toBe('  5 cron');
  });
});
