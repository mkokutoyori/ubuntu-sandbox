/**
 * What was measured: every line below was typed in bash 5.2.21 and dash 0.5.12
 * on a real machine, as an unprivileged user, stdout and stderr together. The
 * child's pid is written PID, and the parent shell is named bash here.
 *
 * The rules behind the lines: bash 5.2 trap.c (run_pending_traps, the status
 * 128+n of an interrupted wait), jobs.c notify_of_job_status (which signal is
 * announced, and how), dash jobs.c sprint_status.
 *
 * Discrimination on the parent tree: 35 of the 42 cases fall. The seven
 * that pass either way are witnesses: the ignored signal (trap ""), the listing
 * of a running job (twice), the INT trap raised by the shell on itself, and the
 * untrapped INT, WINCH and PIPE, which never had a message.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

const RECORDED: ReadonlyArray<readonly [string, string]> = [
  ["bash -c 'trap \"echo got\" USR1; (sleep 0.3; kill -USR1 $$) & wait; echo \"end $?\"'", "got\nend 138"],
  ["bash -c 'trap \"echo got\" USR1; (sleep 0.3; kill -USR1 $$) & sleep 1; echo \"end $?\"'", "got\nend 0"],
  ["bash -c 'trap \"echo got\" USR1; kill -USR1 $$ & wait; echo \"end $?\"'", "got\nend 138"],
  ["bash -c '(sleep 0.3; kill $$) & sleep 1; echo no'; echo $?", "Terminated\n143"],
  ["bash -c '(sleep 0.3; kill $$) & wait; echo no'; echo $?", "Terminated\n143"],
  ["bash -c 'kill -9 $$ & sleep 1; echo no'; echo $?", "bash: line 1: PID Killed                  bash -c 'kill -9 $$ & sleep 1; echo no'\n137"],
  ["bash -c 'trap \"echo t; exit 3\" TERM; (sleep 0.3; kill $$) & while :; do sleep 0.1; done'; echo $?", "t\n3"],
  ["bash -c 'trap \"echo bye\" EXIT; (sleep 0.3; kill $$) & sleep 1; echo no'; echo $?", "bye\nTerminated\n143"],
  ["bash -c 'trap \"echo x\" ALRM; (sleep 0.3; kill -ALRM $$) & echo a; sleep 0.5; echo b'", "a\nx\nb"],
  ["bash -c '(kill $$); echo no'; echo $?", "Terminated\n143"],
  ["bash -c 'trap \"echo in\" USR1; (kill -USR1 $$); echo z'", "in\nz"],
  ["bash -c 'trap \"echo in\" USR1; bash -c \"kill -USR1 $$\"; echo z'", "in\nz"],
  ["bash -c 'kill $$; echo no'; echo $?", "Terminated\n143"],
  ["bash -c 'trap \"echo got\" USR1; (sleep 0.3; kill -USR1 $$) & sleep 2 & wait; echo \"end $?\"; jobs | wc -l'", "got\nend 138\n2"],
  ["bash -c 'trap \"\" USR1; (kill -USR1 $$) & wait; echo \"end $?\"'", "end 0"],
  ["bash -c 'kill -USR1 $$; echo no'; echo $?", "bash: line 1: PID User defined signal 1   bash -c 'kill -USR1 $$; echo no'\n138"],
  ["bash -c 'trap \"echo int\" INT; (sleep 0.1; kill -INT $$) & sleep 0.3; echo z'", "int\nz"],
  ["bash -c 'trap \"echo got; trap - USR1\" USR1; (kill -USR1 $$); (kill -USR1 $$); echo no'; echo $?", "got\nbash: line 1: PID User defined signal 1   bash -c 'trap \"echo got; trap - USR1\" USR1; (kill -USR1 $$); (kill -USR1 $$); echo no'\n138"],
  ["bash -c 'x=$(kill -USR1 $$; echo in); echo no'; echo $?", "bash: line 1: PID User defined signal 1   bash -c 'x=$(kill -USR1 $$; echo in); echo no'\n138"],
  ["bash -c 'trap \"echo H\" HUP; for i in 1 2 3; do echo $i; [ $i = 2 ] && (kill -HUP $$); done'", "1\n2\nH\n3"],
  ["bash -c 'trap \"echo H\" HUP; /usr/bin/kill -HUP $$; echo z'", "H\nz"],
  ["bash -c 'trap \"n=1\" USR1; (sleep 0.3; kill -USR1 $$) & while [ -z \"$n\" ]; do sleep 0.1; done; echo \"n=$n\"'", "n=1"],
  ["bash -c 'f() { (sleep 0.2; kill -TERM $$) & sleep 0.5; echo in; }; trap \"echo T\" TERM; f; echo out'", "T\nin\nout"],
  ["sh -c 'trap \"echo got\" USR1; (sleep 0.3; kill -USR1 $$; sleep 0.5) & wait; echo \"end $?\"'", "got\nend 138"],
  ["sh -c 'trap \"echo got\" USR1; (sleep 0.3; kill -USR1 $$; sleep 0.5; exit 4) & wait $!; echo \"end $?\"; wait $!; echo \"e2 $?\"'", "got\nend 138\ne2 4"],
  ["bash -c 'trap \"echo got\" USR1; (sleep 0.3; kill -USR1 $$; sleep 0.5; exit 4) & wait $!; echo \"end $?\"; wait $!; echo \"e2 $?\"'", "got\nend 138\ne2 4"],
  ["bash -c 'trap \"echo got\" USR1; (sleep 0.3; kill -USR1 $$; sleep 0.5; exit 4) & wait; echo \"end $?\"; jobs; wait; echo \"e2 $?\"'", "got\nend 138\n[1]+  Running                 ( sleep 0.3; kill -USR1 $$; sleep 0.5; exit 4 ) &\ne2 0"],
  ["bash -c 'sleep 2 & jobs | wc -l'", "1"],
  ["bash -c 'sleep 2 & jobs'", "[1]+  Running                 sleep 2 &"],
  ["sh -c 'kill -9 $$'; echo $?", "bash: line 1: PID Killed                  sh -c 'kill -9 $$'\n137"],
  ["sh -c 'kill $$'; echo $?", "Terminated\n143"],
  ["sh -c \"bash -c 'kill -9 \\$\\$'; echo \\$?\"", "Killed\n137"],
  ["sh -c \"bash -c 'kill \\$\\$'; echo \\$?\"", "Terminated\n143"],
  ["bash -c 'trap \"echo bye\" EXIT; kill -9 $$'; echo $?", "bash: line 1: PID Killed                  bash -c 'trap \"echo bye\" EXIT; kill -9 $$'\n137"],
  ["bash -c 'trap \"echo bye\" EXIT; kill -HUP $$'; echo $?", "bye\nbash: line 1: PID Hangup                  bash -c 'trap \"echo bye\" EXIT; kill -HUP $$'\n129"],
  ["bash -c 'trap \"echo int $?\" INT; sleep 0.1; kill -INT $$; echo z'", "int 0\nz"],
  ["bash -c 'kill -INT $$; echo z'; echo $?", "130"],
  ["bash -c 'kill -WINCH $$; echo z'; echo $?", "z\n0"],
  ["bash -c 'kill -PIPE $$; echo z'; echo $?", "141"],
  ["bash -c '(kill -ALRM $$) & sleep 0.2; echo z'; echo $?", "bash: line 1: PID Alarm clock             bash -c '(kill -ALRM $$) & sleep 0.2; echo z'\n142"],
];

describe('a signal reaches the shell that runs', () => {
  let server: LinuxServer;
  let session: ReturnType<LinuxServer['openShellSession']>;

  const typed = async (line: string): Promise<string> => {
    await server.executeCommandInSession(`cat > /tmp/line <<'STOP'\n${line}\nSTOP`, session);
    const shown = await server.executeCommandInSession('bash -c "$(cat /tmp/line)"', session);
    return shown.replace(/^(bash: line 1:) +\d+ /gm, '$1 PID ').trimEnd();
  };

  beforeEach(() => {
    server = new LinuxServer('linux-server', 'S', 0, 0);
    session = server.openShellSession({ user: 'root' });
  });

  it.each(RECORDED)('%s', async (line, shown) => {
    expect(await typed(line)).toBe(shown);
  });

  it('a second wait finds the child that the first one left running', async () => {
    expect(await typed(`bash -c 'trap "echo got" USR1; (sleep 0.3; kill -USR1 $$; sleep 1) & wait; wait; echo "$? $SECONDS"'`)).toBe('got\n0 1');
  });

  it('a script run from its file receives them as well', async () => {
    await server.executeCommandInSession(`printf '%s\\n' 'trap "echo caught" TERM' '(sleep 1; kill $$) &' 'sleep 2' 'echo end' > /tmp/s.sh`, session);
    expect(await server.executeCommandInSession('bash /tmp/s.sh', session)).toBe('caught\nend');
  });
});
