/**
 * The engine replaces a captured `$NAME` in the commands it types with the same name grammar the renderer uses, `[A-Z][A-Z0-9_]*`.
 * Measured before the fix: the engine substituted `\$([A-Z]+)` while `render.ts` substituted `\$([A-Z][A-Z0-9_]*)`, two writings of one
 * grammar. With a capture `WORD` and a capture `WORD_1`, the engine read `$WORD_1` as `$WORD` followed by `_1` and sent the machine
 * `echo "[zorglub_1]"`, which the book then printed as typed: the value of the wrong variable, with nothing to say so.
 * Discriminated with git stash on src/labs/tutorial: 2 of the 3 cases fall (the machine and the book both get `zorglub_1`). Pass either
 * way: the WITNESS that a name made of letters only was already replaced.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import type { Equipment } from '@/network/equipment/Equipment';
import { runTutorial, type TutorialRun } from '@/labs/tutorial/engine';
import { renderTutorial } from '@/labs/tutorial/render';

let run: TutorialRun;

beforeAll(async () => {
  const server = new LinuxServer('linux-server', 'SRV-A', 0, 0);
  const devices = new Map<string, Equipment>([['SRV-A', server]]);
  run = await runTutorial(devices, [
    { id: 'capture', device: 'SRV-A', kind: 'shell', input: 'echo zorglub', expects: [], capture: { WORD: /^(zorglub)$/m, WORD_1: /^(zorglub)$/m } },
    { id: 'letters', device: 'SRV-A', kind: 'shell', input: 'echo "[$WORD]"', expects: [] },
    { id: 'digits', device: 'SRV-A', kind: 'shell', input: 'echo "[$WORD_1]"', expects: [] },
  ]);
}, 120_000);

const outputOf = (id: string): string => run.records.find((record) => record.step.id === id)?.output.trim() ?? '';

describe('the engine and the book substitute the same variable names', () => {
  it('WITNESS: a name made of letters only reaches the machine replaced', () => {
    expect(outputOf('letters')).toBe('[zorglub]');
  });

  it('a name with an underscore and a digit reaches the machine replaced too', () => {
    expect(outputOf('digits')).toBe('[zorglub]');
  });

  it('the book prints the command with the value of the whole name', () => {
    expect(renderTutorial('{{step:digits}}', run)).toContain('echo "[zorglub]"');
  });
});
