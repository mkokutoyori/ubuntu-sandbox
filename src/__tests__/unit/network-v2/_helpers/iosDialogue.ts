import { expect } from 'vitest';
import type { CiscoRouter } from '@/network/devices/CiscoRouter';
import type { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { isInteractionPlanner } from '@/shell/interaction/CommandInteraction';
import { InteractionPlanRunner } from '@/shell/interaction/InteractionPlanRunner';

export async function iosDialogue(device: CiscoRouter | CiscoSwitch, line: string, answers: string[], mode = 'config'): Promise<string> {
  const shell = device.getShell() as unknown;
  const plan = isInteractionPlanner(shell) ? shell.interactionPlanFor(line, { mode, device }) : null;
  if (!plan) return 'NO-PLAN';
  const runner = new InteractionPlanRunner(plan, (command) => device.executeCommand(command));
  let progress = await runner.start();
  const screen = [...progress.lines];
  while (progress.pending !== undefined) {
    const answer = answers.shift();
    if (answer === undefined) throw new Error(`no answer left for "${progress.pending.promptText}"\n${screen.join('\n')}`);
    screen.push(`${progress.pending.promptText}${progress.pending.kind === 'password' ? '' : answer}`);
    progress = await runner.provide(answer);
    screen.push(...progress.lines);
  }
  expect(answers).toEqual([]);
  return screen.join('\n');
}
