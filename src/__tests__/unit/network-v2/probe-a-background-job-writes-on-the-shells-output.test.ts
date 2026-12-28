/**
 * A background job writes on the output of the shell that launched it, when it writes it.
 *
 * Authority: the scripted lines were recorded from bash 5.2.21 and dash 0.5.12 run without privileges; the terminal lines were read in
 * an interactive bash 5.2.21 on a pseudo-terminal.
 *
 * Measured before: `(echo hi) & wait`, `{ echo hi; } &`, `for … done &` and `nosuch & wait` printed nothing, in a script, under `-c` and
 * at a terminal; the text was kept aside and only `fg` showed it. `wait` on a killed job answered 0, `x=1 &` changed the shell.
 *
 * Discriminated against the parent commit: 46 of 73 cases fall. The others have no job that writes late (a job redirected to a file, a status
 * read by `wait`, a foreground `2>`) and serve as witnesses.
 *
 * A pipeline in the background (measured on 6eeddfc29): only its last stage left the shell, so that `sleep 3 | cat &` held the shell for three seconds,
 * `jobs` missed the pipeline one time in four, and `sleep 2 | false &` was no job at all. The cases with SECONDS and `false` fall there; `sleep 1 | cat & jobs`
 * and `echo a | f &` fall by moments. The terminal is a login shell, whose messages begin with `-bash:`.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';

let run: (line: string) => Promise<string>;

beforeAll(async () => {
  const machine = new LinuxServer('linux-server', 'P', 0, 0);
  const root = machine.openShellSession({ user: 'root' });
  await machine.executeCommandInSession('useradd -m zed', root);
  const user = machine.openShellSession({ user: 'zed' });
  run = async (line) => {
    await machine.executeCommandInSession('rm -rf /tmp/w; mkdir -p /tmp/w/d; printf "a b\\nc\\n" > /tmp/w/f; echo x > /tmp/w/no; chmod 0 /tmp/w/no; chmod 777 /tmp/w; chmod 666 /tmp/w/f', root);
    await machine.executeCommandInSession(`cd /tmp/w; cat > /tmp/s <<'STOP'\n${line}\necho "rc=$?"\nSTOP`, user);
    const answer = await machine.executeCommandInSession(
      'env -i PATH=/usr/bin:/bin HOME=/root LANG=C.UTF-8 bash -c "$(cat /tmp/s)" </dev/null', user,
    );
    return `${answer.replace(/\n$/, '')}\n`;
  };
});

describe('in a script and under -c', () => {
  it.each([
    ["echo '(echo hi) & wait' > f; bash f", "hi\nrc=0\n"],
    ["echo '(echo hi) & wait $!; echo $?' > f; bash f", "hi\n0\nrc=0\n"],
    ["echo '{ echo hi; } & wait $!; echo $?' > f; bash f", "hi\n0\nrc=0\n"],
    ["echo '{ echo hi; echo err >&2; } & wait $!; echo $?' > f; bash f", "hi\nerr\n0\nrc=0\n"],
    ["echo '{ echo hi; } & sleep 1; echo z' > f; bash f", "hi\nz\nrc=0\n"],
    ["echo '{ echo hi; } & ' > f; bash f; sleep 1", "hi\nrc=0\n"],
    ["echo '{ echo hi; } > o & wait; cat o' > f; bash f", "hi\nrc=0\n"],
    ["echo '{ nosuch; } 2> o & wait; cat o' > f; bash f", "f: line 1: nosuch: command not found\nrc=0\n"],
    ["echo 'sleep 1 && echo hi & wait $!; echo $?' > f; bash f", "hi\n0\nrc=0\n"],
    ["echo 'for i in 1 2; do echo $i; done & wait $!; echo $?' > f; bash f", "1\n2\n0\nrc=0\n"],
    ["bash -c '(echo hi) & wait $!; echo $?'", "hi\n0\nrc=0\n"],
    ["bash -c '{ nosuch; } & wait $!; echo $?'", "bash: line 1: nosuch: command not found\n127\nrc=0\n"],
    ["(echo hi) & wait $!; echo $?", "hi\n0\nrc=0\n"],
    ["{ nosuch; } & wait $!; echo $?", "bash: line 1: nosuch: command not found\n127\nrc=0\n"],
    ["nosuch & wait $!; echo $?", "bash: line 1: nosuch: command not found\n127\nrc=0\n"],
    ["echo '{ echo a; sleep 1; echo b; } & sleep 0.5; echo z; wait; echo end' > f; bash f", "a\nz\nb\nend\nrc=0\n"],
    ["echo '(sleep 1; echo hi) & wait $!; echo z' > f; bash f > o; cat o", "hi\nz\nrc=0\n"],
    ["echo '{ echo hi; echo err >&2; } & wait' > f; bash f 2> o; cat o", "hi\nerr\nrc=0\n"],
    ["x=$( (sleep 1; echo hi) & echo a ); echo \"$x\"", "a\nhi\nrc=0\n"],
    ["x=$( { echo hi; } & wait; echo a ); echo \"$x\"", "hi\na\nrc=0\n"],
    ["{ echo hi & wait; } | cat; echo z", "hi\nz\nrc=0\n"],
    ["{ (sleep 1; echo hi) & } | cat; echo z", "hi\nz\nrc=0\n"],
    ["{ (sleep 1; echo hi) & echo a; wait; } > o; cat o", "a\nhi\nrc=0\n"],
    ["f() { echo in; sleep 1; echo out; }; f & sleep 0.5; echo z; wait", "in\nz\nout\nrc=0\n"],
    ["echo hi & sleep 0.3; echo z", "hi\nz\nrc=0\n"],
    ["sleep 0.5 && echo hi & sleep 0.2; echo z; wait", "z\nhi\nrc=0\n"],
    ["false || echo hi & wait $!; echo $?", "hi\n0\nrc=0\n"],
    ["true && false & wait $!; echo $?", "1\nrc=0\n"],
    ["for i in 1 2 3; do echo $i & wait; done", "1\n2\n3\nrc=0\n"],
    ["for i in 1 2; do (sleep $i; echo $i) & done; wait; echo end", "1\n2\nend\nrc=0\n"],
    ["if true; then echo hi; fi & wait", "hi\nrc=0\n"],
    ["case a in a) echo hi;; esac & wait", "hi\nrc=0\n"],
    ["[[ a == a ]] & wait $!; echo $?", "0\nrc=0\n"],
    ["(( 0 )) & wait $!; echo $?", "1\nrc=0\n"],
    ["x=1 & wait; echo \"[$x]\"", "[]\nrc=0\n"],
    ["{ x=1; cd /; } & wait; echo \"[$x] $PWD\"", "[] /tmp/w\nrc=0\n"],
    ["echo a | cat & wait; echo z", "a\nz\nrc=0\n"],
    ["echo a | { cat; sleep 0.3; echo b; } & wait; echo z", "a\nb\nz\nrc=0\n"],
    ["bash -c 'echo $PPID' > /dev/null & wait $!; echo $?", "0\nrc=0\n"],
    ["(exit 3) & wait $!; echo $?", "3\nrc=0\n"],
    ["{ exit 4; } & wait $!; echo $?", "4\nrc=0\n"],
    ["sh -c 'echo hi & wait; echo z'", "hi\nz\nrc=0\n"],
    ["sh -c '{ echo a; nosuch; } & wait; echo z'", "a\nsh: 1: nosuch: not found\nz\nrc=0\n"],
    ["sh -c '(sleep 1; echo hi) & sleep 0.3; echo z; wait $!; echo $?'", "z\nhi\n0\nrc=0\n"],
    ["{ sleep 0.5; echo hi; } & p=$!; kill $p; wait $p; echo $?", "143\nrc=0\n"],
    ["sleep 5 & kill $!; wait $!; echo $?", "143\nrc=0\n"],
    ["echo hi > o & wait; cat o", "hi\nrc=0\n"],
    ["{ echo hi > o; } & wait; cat o", "hi\nrc=0\n"],
    ["trap 'echo bye' EXIT; echo hi & wait", "hi\nrc=0\nbye\n"],
    ["printf 'x\\n' & printf 'y\\n' >&2 & wait", "x\ny\nrc=0\n"],
    ["echo 'echo a; sleep 1; echo b' > g; bash g & sleep 0.5; echo z; wait", "a\nz\nb\nrc=0\n"],
    ["jobs; sleep 1 & jobs; wait; jobs", "[1]+  Running                 sleep 1 &\nrc=0\n"],
    ["jobs; { sleep 1; echo x; } & jobs; wait", "[1]+  Running                 { sleep 1; echo x; } &\nx\nrc=0\n"],
    ["sleep 1 | cat & jobs; wait", "[1]+  Running                 sleep 1 | cat &\nrc=0\n"],
    ["SECONDS=0; sleep 3 | cat & echo $SECONDS; wait; echo $SECONDS", "0\n3\nrc=0\n"],
    ["sleep 2 | false & wait $!; echo $?", "1\nrc=0\n"],
    ["f() { cat; echo f; }; echo a | f & wait; echo z", "a\nf\nz\nrc=0\n"],
    ["sleep 0.2 && echo hi & jobs; wait", "[1]+  Running                 sleep 0.2 && echo hi &\nhi\nrc=0\n"],
    ["echo '(sleep 1; echo hi) &' > f; bash f; echo a; sleep 2; echo z", "a\nhi\nz\nrc=0\n"],
    ["echo '(sleep 1; echo hi) &' > f; bash f > o; echo a; sleep 2; cat o; echo z", "a\nhi\nz\nrc=0\n"],
    ["echo '(sleep 1; echo hi) &' > f; x=$(bash f); echo \"[$x]\"", "[hi]\nrc=0\n"],
    ["echo '(sleep 1; echo hi) &' > f; bash f | cat; echo z", "hi\nz\nrc=0\n"],
    ["echo 'echo a; sleep 1; echo b' > g; bash g & sleep 0.5; echo z; wait", "a\nz\nb\nrc=0\n"],
    ["echo 'echo a; echo a >&2; echo b' > g; bash g 2>/dev/null", "a\nb\nrc=0\n"],
    ["echo 'echo a; echo a >&2; echo b' > g; bash g >/dev/null", "a\nrc=0\n"],
    ["echo 'printf a; printf b >&2; printf c' > g; bash g; echo", "abc\nrc=0\n"],
    ["echo 'printf a; printf b >&2; printf c' > g; bash g 2>/dev/null; echo", "ac\nrc=0\n"],
    ["echo 'printf a' > g; bash g & wait; echo", "a\nrc=0\n"],
    ["sh -c 'printf a; printf b >&2'; echo", "ab\nrc=0\n"],
    ["sh -c 'nosuch; echo a' 2> o; cat o", "a\nsh: 1: nosuch: not found\nrc=0\n"],
    ["bash -c 'ls /nono; echo a' 2> o; cat o", "a\nls: cannot access '/nono': No such file or directory\nrc=0\n"],
  ])('%s', async (line, recorded) => {
    expect(await run(line)).toBe(recorded);
  });
});

describe('at a terminal', () => {
  it('shows what the job writes, then the notice, and wait leaves the notice to the prompt', async () => {
    const machine = new LinuxServer('linux-server', 'T', 0, 0);
    const shell = machine.openShellSession({ user: 'root', readsTerminal: true });
    const type = async (line: string): Promise<string> => (await machine.executeCommandInSession(line, shell)).replace(/^(\[\d\]) \d+$/m, '$1 PID');
    expect(await type('echo hi &')).toBe('[1] PID\nhi');
    expect(await type('true')).toBe('[1]+  Done                    echo hi');
    expect(await type('(sleep 1; echo hi) &')).toBe('[1] PID');
    expect(await type('sleep 2')).toBe('hi\n[1]+  Done                    ( sleep 1; echo hi )');
    expect(await type('{ echo a; sleep 2; echo b; } & sleep 1; echo z; wait')).toBe('[1] PID\na\nz\nb\n[1]+  Done                    { echo a; sleep 2; echo b; }');
    expect(await type('sleep 3 & wait %1')).toBe('[1] PID\n[1]+  Done                    sleep 3');
    expect(await type('nosuch &')).toBe('[1] PID\n-bash: nosuch: command not found');
    expect(await type('sleep 1 | cat & jobs')).toBe('[2] PID\n[1]-  Exit 127                nosuch\n[2]+  Running                 sleep 1 | cat &');
  });

  it('announces a killed job once a program has run after the kill, and says nothing without job control', async () => {
    const machine = new LinuxServer('linux-server', 'K', 0, 0);
    const shell = machine.openShellSession({ user: 'root', readsTerminal: true });
    const type = (line: string): Promise<string> => machine.executeCommandInSession(line, shell);
    const launch = (): Promise<string> => type('sleep 100 &');
    await launch();
    expect(await type('kill -9 $!')).toBe('');
    expect(await type('echo n')).toBe('n\n[1]+  Killed                  sleep 100');
    await launch();
    expect(await type('kill $!; /bin/true')).toBe('[1]+  Terminated              sleep 100');
    await launch();
    expect(await type('pkill sleep')).toBe('[1]+  Terminated              sleep 100');
    await launch();
    expect(await type('/usr/bin/kill -9 $!')).toBe('[1]+  Killed                  sleep 100');
    await type('set +m');
    await launch();
    expect(await type('kill $!; /bin/true')).toBe('');
    expect(await type('echo a')).toBe('a');
    await launch();
    expect(await type('kill -STOP $!; /bin/true')).toBe('');
    expect(await type('jobs')).toBe('[1]+  Running                 sleep 100 &');
  });

  it('keeps a background capture open until it is killed and prints its packets as they come', async () => {
    const machine = new LinuxServer('linux-server', 'A', 0, 0);
    const peer = new LinuxServer('linux-server', 'B', 0, 0);
    new Cable('c').connect(machine.getPort('eth0')!, peer.getPort('eth0')!);
    await machine.executeCommand('ip addr add 10.0.0.1/24 dev eth0; ip link set eth0 up');
    await peer.executeCommand('ip addr add 10.0.0.2/24 dev eth0; ip link set eth0 up');
    const shell = machine.openShellSession({ user: 'root', readsTerminal: true });
    const type = (line: string): Promise<string> => machine.executeCommandInSession(line, shell);
    expect(await type('tcpdump -nn icmp &')).toContain('listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes');
    expect(await type('ping -c 3 10.0.0.2')).toMatch(/seq 3, length 64/);
    expect(await type('jobs')).toContain('Running                 tcpdump -nn icmp &');
    expect(await type('pkill tcpdump')).toContain('6 packets captured');
  });

  it('refuses the output file of a background network command as the shell does', async () => {
    const machine = new LinuxServer('linux-server', 'R', 0, 0);
    await machine.executeCommand('useradd -m zed');
    const shell = machine.openShellSession({ user: 'zed', readsTerminal: true });
    expect(await machine.executeCommandInSession('ping -c 1 127.0.0.1 > /etc/x &', shell)).toMatch(/^\[1\] \d+\nbash: \/etc\/x: Permission denied$/);
    expect(await machine.executeCommandInSession('true', shell)).toBe('[1]+  Exit 1                  ping -c 1 127.0.0.1 > /etc/x');
  });

  it('mails what a cron job left in the background wrote, and no job notice from at', async () => {
    const machine = new LinuxServer('linux-server', 'M', 0, 0);
    await machine.executeCommand('echo "* * * * * (sleep 2; echo late) &" | crontab -');
    machine.advanceTime(61_000);
    expect(await machine.executeCommand('cat /var/mail/root')).toContain('\n\nlate\n');
    await machine.executeCommand('crontab -r; rm /var/mail/root; echo "(sleep 2; echo lost) & echo kept" | at now');
    machine.advanceTime(61_000);
    const mail = await machine.executeCommand('cat /var/mail/root');
    expect(mail).toContain('\n\nkept\n');
    expect(mail).not.toMatch(/\[1\]|lost/);
  });
});
