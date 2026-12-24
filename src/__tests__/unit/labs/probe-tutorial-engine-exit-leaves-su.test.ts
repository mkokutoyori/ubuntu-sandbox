/**
 * The tutorial engine replays `exit` the way the terminal does: inside `su - user` it leaves the su shell and the session is root again.
 * Measured before the fix: a step `su - camille` … `exit` left the engine's root session as camille (the command went to the bash builtin,
 * which does not pop the su frame; only LinuxTerminalSession routes `exit` through handleExitInSession), so the next step of the same
 * device ran unprivileged: `ufw status` answered "ERROR: You need to be root to run this script" and `ss -tlnp` lost its process names.
 * A real terminal prints "logout" when the login shell opened by `su -` exits, and so does LinuxTerminalSession.
 * Discriminated with git stash on src/labs: 2 of the 3 cases fall. The witness passes either way: inside su, the user is camille.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import type { Equipment } from '@/network/equipment/Equipment';
import { runTutorial, type TutorialRun } from '@/labs/tutorial/engine';

let run: TutorialRun;

beforeAll(async () => {
  const server = new LinuxServer('linux-server', 'SRV-A', 0, 0);
  await server.executeCommand('useradd -m camille');
  run = await runTutorial(new Map<string, Equipment>([['SRV-A', server]]), [
    { id: 'into-su', device: 'SRV-A', kind: 'shell', input: 'su - camille\nwhoami\nexit', expects: [] },
    { id: 'after', device: 'SRV-A', kind: 'shell', input: 'whoami', expects: [] },
  ]);
}, 120_000);

describe('exit leaves the su shell in a replayed step', () => {
  it('WITNESS: inside su the user is camille', () => {
    expect(run.records[0].parts[1].output).toBe('camille');
  });

  it('exit prints logout, as the terminal does', () => {
    expect(run.records[0].parts[2].output).toBe('logout');
  });

  it('the next step of the same device runs as root again', () => {
    expect(run.records[1].output).toBe('root');
  });
});
