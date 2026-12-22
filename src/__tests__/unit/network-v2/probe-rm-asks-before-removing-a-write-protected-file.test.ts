/**
 * rm asks before it removes a write-protected file, as coreutils 8.32 does. Sources read outside the repository: coreutils
 * v8.32 src/remove.c (prompt(): the question is asked only when stdin is a terminal or -i is given, never for root, whose
 * can_write_any_file() is true, never for a symbolic link; "%s: remove write-protected %s %s? ", "%s: descend into
 * write-protected directory %s? ", an empty directory asked once with "remove"; a declined answer is RM_USER_DECLINED and
 * leaves the exit status 0), src/rm.c (-f, -i, -I and --interactive=WHEN, ignore_missing_files, ---presume-input-tty),
 * gnulib file_type() (the kind of file named in the question, shared with stat).
 * Measured before: rm never asked about a write-protected file and removed it; `rm -ri` on an empty directory asked
 * twice (descend, then remove); the terminal had no way to answer rm's questions.
 * Discriminated with git stash on src/network: 5 of the 6 cases fall. Pass either way: the WITNESS that rm -f removes a
 * write-protected file without a question.
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import type { CommandInteractionPlan, InteractionRuntime } from '@/shell/interaction/CommandInteraction';

function server(): LinuxServer {
  const machine = new LinuxServer('linux-server', 'SRV');
  machine.powerOn();
  return machine;
}

async function asCamille(machine: LinuxServer, line: string): Promise<string> {
  return machine.executeCommand(`su camille -c "${line}"`);
}

async function withCamille(): Promise<LinuxServer> {
  const machine = server();
  await machine.executeCommand('useradd -m camille');
  return machine;
}

async function typedAtTheTerminal(machine: LinuxServer, line: string, answers: string[]): Promise<string[] | null> {
  const plan = machine.interactionPlanFor(line, { currentUser: machine.getCurrentUser(), currentUid: machine.getCurrentUid() }) as CommandInteractionPlan | null;
  if (plan === null) return null;
  const screen: string[] = [];
  const values = new Map<string, string>();
  const runtime: InteractionRuntime = {
    exec: (command) => machine.executeCommand(command),
    output: (text) => { screen.push(text); },
    clearScreen: () => {},
    values,
    metadata: new Map(),
  };
  const labels = new Map<string, number>();
  plan.steps.forEach((step, index) => { if (step.kind === 'label') labels.set(step.name, index); });
  for (let index = 0, guard = 0; index < plan.steps.length && guard < 100; guard++) {
    const step = plan.steps[index];
    if (step.kind === 'branch') {
      const target = step.to(values);
      index = target === null ? index + 1 : labels.get(target) ?? index + 1;
      continue;
    }
    if (step.kind === 'text') {
      const answer = answers.shift() ?? '';
      screen.push(`${step.prompt}${answer}`);
      if (step.storeAs) values.set(step.storeAs, answer);
    }
    if (step.kind === 'output') screen.push(...step.lines);
    if (step.kind === 'run') await step.run(runtime);
    index++;
  }
  return screen;
}

describe('rm asks before it removes a write-protected file', () => {
  it('on a terminal with nobody to answer, the question is asked and the file stays', async () => {
    const s = await withCamille();
    expect(await asCamille(s, 'cd; touch a b; chmod 444 a; rm a b; echo \\$?; ls')).toBe(
      "rm: remove write-protected regular empty file 'a'? \n0\na",
    );
  });

  it('a piped yes answers it, and root is never asked', async () => {
    const s = await withCamille();
    expect(await asCamille(s, 'cd; touch a; chmod 444 a; echo y | rm -i a; ls')).toBe(
      "rm: remove write-protected regular empty file 'a'? ",
    );
    expect(await s.executeCommand('touch /root/r; chmod 444 /root/r; rm /root/r; ls /root/r')).toBe(
      "ls: cannot access '/root/r': No such file or directory",
    );
  });

  it('a write-protected directory is asked about before rm -r descends into it', async () => {
    const s = await withCamille();
    expect(await asCamille(s, 'cd; mkdir -p d/e; touch d/e/f; chmod 555 d/e; rm -r d; echo \\$?; ls -d d/e')).toBe(
      "rm: descend into write-protected directory 'd/e'? \n0\nd/e",
    );
  });

  it('an empty directory is asked once by rm -ri', async () => {
    const s = server();
    expect(await s.executeCommand('mkdir /tmp/v; echo y | rm -ri /tmp/v; ls -d /tmp/v')).toBe(
      "rm: remove directory '/tmp/v'? \nls: cannot access '/tmp/v': No such file or directory",
    );
  });

  it('the terminal asks each question in turn and the answers decide', async () => {
    const s = await withCamille();
    await s.executeCommand('su camille -c "cd; touch p q r; chmod 444 p r"');
    await s.executeCommand('su - camille');
    expect(await typedAtTheTerminal(s, 'rm p q r absent', ['y', 'n'])).toEqual([
      "rm: remove write-protected regular empty file 'p'? y",
      "rm: remove write-protected regular empty file 'r'? n",
      "rm: cannot remove 'absent': No such file or directory",
    ]);
    expect(await s.executeCommand('ls')).toBe('r');
  });

  it('WITNESS: rm -f removes a write-protected file without a question', async () => {
    const s = await withCamille();
    expect(await asCamille(s, 'cd; touch a; chmod 444 a; rm -f a; ls; echo \\$?')).toBe('0');
  });
});
