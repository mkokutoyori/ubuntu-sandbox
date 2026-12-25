/*
 * Mesure : `time ssh hote` repondait « ssh: command not found », `time a | b` ne mesurait que `a`, `time { …; }`
 * etait une erreur de syntaxe et TIMEFORMAT n'etait pas lu, parce que `time` etait une commande. C'est un mot reserve
 * place devant un pipeline (bash 5.2.21, parse.y timespec, execute_cmd.c time_command et print_formatted_time).
 * REAL est la sortie du meme script sous un vrai bash 5.2.21 sans privilege, les durees remplacees par N.
 * L'horloge lue dans un groupe en arriere-plan, un bash -c ou un timeout ignorait aussi ses propres `sleep`.
 * 5 cas sur 6 tombent sur l'arbre parent ; « is no command of dash » passe des deux cotes (temoin).
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

const SCRIPT = `time true
echo rc $?
time -p sleep 2
time sleep 2 | cat
time
! time false; echo $?
time { sleep 1; sleep 1; }
TIMEFORMAT='%0R %1lU %P %%'
time sleep 1
TIMEFORMAT='%x'
time true
TIMEFORMAT=
time true
unset TIMEFORMAT
\\time true
"time" true
f() { time -p ls | wc -l; time ! true; }
declare -f f
type time
alias t='time -p'
time nosuch
time -- true
time -x 2>&1 | tail -1
{ time true; } 2>/dev/null
x=$( { time -p sleep 1; } 2>&1 ); echo "$x"
time for i in 1 2; do sleep 1; done
time sleep 1 & wait
time ; echo after
`;

const REAL = `
real	0mNs
user	0mNs
sys	0mNs
rc 0
real N
user N
sys N

real	0mNs
user	0mNs
sys	0mNs

real	0mNs
user	0mNs
sys	0mNs

real	0mNs
user	0mNs
sys	0mNs
0

real	0mNs
user	0mNs
sys	0mNs
1 0mNs N %
/root/tm.sh: line 11: TIMEFORMAT: \`x': invalid format character
/root/tm.sh: line 15: time: command not found
/root/tm.sh: line 16: time: command not found
f () 
{ 
    time -p ls | wc -l;
    time ! true
}
time is a shell keyword
/root/tm.sh: line 21: nosuch: command not found

real	0mNs
user	0mNs
sys	0mNs
real N
user N
sys N
/root/tm.sh: line 23: -x: command not found

real	0mNs
user	0mNs
sys	0mNs
real N
user N
sys N

real	0mNs
user	0mNs
sys	0mNs

real	0mNs
user	0mNs
sys	0mNs

real	0mNs
user	0mNs
sys	0mNs
after
`;

const withoutDurations = (text: string): string => text.replace(/\d+\.\d+/g, 'N');

async function script(server: LinuxServer, text: string): Promise<string> {
  await server.executeCommand(`cat > /root/tm.sh <<'FINFIN'\n${text}FINFIN`);
  return server.executeCommand('mkdir -p /w; cd /w; bash /root/tm.sh 2>&1');
}

describe('time is a reserved word', () => {
  it('prints what a real bash prints', async () => {
    expect(withoutDurations(await script(new LinuxServer('linux-server', 's'), SCRIPT)).trimEnd()).toBe(REAL.trimEnd());
  });

  it('measures the whole pipeline, group or background job', async () => {
    const report = await script(new LinuxServer('linux-server', 's'), 'time -p sleep 2 | cat\ntime -p { sleep 1; sleep 2; }\ntime -p sleep 4 & wait\n');
    expect(report.match(/^real \d/gm)).toEqual(['real 2', 'real 3', 'real 4']);
  });

  it('times a command that crosses the network', async () => {
    expect(await new LinuxServer('linux-server', 's').executeCommand('time -p ssh -V')).toMatch(/^OpenSSH_8\.9p1 .*\nreal \d/);
  });

  it('is no command of dash', async () => {
    expect(await new LinuxServer('linux-server', 's').executeCommand('dash -c "time true"')).toBe('dash: 1: time: not found');
  });
});

describe('a command reads the clock after the sleeps of its own group', () => {
  it.each([
    ['a background group', '{ date +%s; sleep 2; date +%s; } & wait\n'],
    ['a shell under timeout', "timeout 9 bash -c 'date +%s; sleep 2; date +%s'\n"],
  ])('in %s', async (_name, text) => {
    const [before, after] = (await script(new LinuxServer('linux-server', 's'), text)).trim().split('\n').map(Number);
    expect(after - before).toBe(2);
  });
});
