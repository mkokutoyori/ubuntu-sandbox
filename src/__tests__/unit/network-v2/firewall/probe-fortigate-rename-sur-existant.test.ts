/*
 * Probe: `rename <a> to <b>` when <b> exists. Captured on a real FortiOS 7.6.2 build3462: it does not refuse with `duplicate name`, it
 * asks "There already exists an entry with the same name, this operation will overwrite the entry!" then "Do you want to continue? (y/n)".
 * Before the change 2 of 4 cases fell (git stash); "leaves both entries untouched" and the witness (rename to a free name) pass either way.
 *
 * Revised when the shell itself started holding the question (until then only the terminal played the confirmation, so a line sent
 * through `execute` — `executeCommand`, an SSH administrator — never reached it, and the next line was run as a command): the
 * untouched case answers `n` instead of typing `show`, which is now the answer, and a case shows that `y` overwrites.
 */
import { describe, it, expect } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { FortiShell } from '@/network/devices/firewall/vendors/fortios/FortiShell';

function lab(): FortiShell {
  const sh = new FortiShell(new FortiGate('firewall-fortinet', 'FGT', 0, 0));
  for (const line of [
    'config firewall address', 'edit "c1"', 'set subnet 10.0.0.0 255.0.0.0', 'next',
    'edit "c2"', 'set subnet 10.1.0.0 255.255.0.0', 'next',
  ]) sh.execute(line);
  return sh;
}

describe('rename onto an existing entry', () => {
  it('asks to overwrite instead of refusing', () => {
    const answer = lab().execute('rename c1 to c2');
    expect(answer).toContain('this operation will overwrite the entry!');
    expect(answer).toContain('Do you want to continue? (y/n)');
    expect(answer).not.toContain('duplicate name');
  });

  it('leaves both entries untouched when it is not confirmed', () => {
    const sh = lab();
    sh.execute('rename c1 to c2');
    expect(sh.getPrompt()).toBe('');
    sh.execute('n');
    const shown = sh.execute('show');
    expect(shown).toContain('edit "c1"');
    expect(shown).toContain('10.1.0.0');
  });

  it('the plan overwrites the target when confirmed', async () => {
    const sh = lab();
    const plan = sh.interactionPlanFor('rename c1 to c2');
    expect(plan).not.toBeNull();
    const values = new Map<string, string>([['forti_rename_confirm', 'yes']]);
    for (const step of plan!.steps) if (step.kind === 'run') await step.run({ values, output: () => {} } as never);
    const shown = sh.execute('show');
    expect(shown).not.toContain('edit "c1"');
    expect(shown).toContain('10.0.0.0');
  });

  it('the next line typed is the answer, as on the console: y overwrites the target', () => {
    const sh = lab();
    sh.execute('rename c1 to c2');
    expect(sh.execute('y')).toBe('');
    const shown = sh.execute('show');
    expect(shown).not.toContain('edit "c1"');
    expect(shown).toContain('10.0.0.0');
  });

  it('witness: renaming to a free name just renames', () => {
    const sh = lab();
    expect(sh.execute('rename c1 to c3')).toBe('');
    expect(sh.execute('show')).toContain('edit "c3"');
  });
});
