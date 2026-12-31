import type { CommandInteractionPlan } from '@/shell/interaction/CommandInteraction';

export async function answered(plan: CommandInteractionPlan | null, ...answers: string[]): Promise<string[]> {
  return answeredOn(undefined, plan, ...answers);
}

export async function answeredOn(runs: ((line: string) => Promise<string>) | undefined, plan: CommandInteractionPlan | null, ...answers: string[]): Promise<string[]> {
  const said: string[] = [];
  const values = new Map<string, string>();
  const exec = runs ?? (() => Promise.reject(new Error('the plan runs a command and the test gave no machine')));
  const steps = plan!.steps;
  for (let at = 0; at < steps.length; at++) {
    const step = steps[at];
    if (step.kind === 'output') said.push(...step.lines);
    else if (step.kind === 'text') { said.push(step.prompt); values.set(step.storeAs, answers.shift() ?? ''); }
    else if (step.kind === 'collect') { values.set(step.storeAs, answers.shift()!); }
    else if (step.kind === 'run') await step.run({ values, exec, output: (text: string) => { said.push(text); } } as never);
    else if (step.kind === 'branch') { const to = step.to(values); if (to !== null) at = steps.findIndex((each) => each.kind === 'label' && each.name === to); }
  }
  return said;
}
