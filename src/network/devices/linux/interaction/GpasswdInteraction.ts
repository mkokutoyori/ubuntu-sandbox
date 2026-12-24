import type { InteractionStep } from '@/shell/interaction/CommandInteraction';

export interface GpasswdPlannerDevice {
  asksGroupPassword?(group: string, asRoot: boolean): boolean;
  typeAheadOnTerminal?(lines: readonly string[]): void;
}

const ATTEMPTS = 3;

export function gpasswdInteractionSteps(
  commandLine: string, words: readonly string[], device: GpasswdPlannerDevice, asRoot: boolean,
): InteractionStep[] | null {
  const [program, group, ...rest] = words;
  if (program !== 'gpasswd' || group === undefined || rest.length > 0 || !/^[^-|;&<>`$(){}~'"\\*?[]+$/.test(group)) return null;
  if (!(device.asksGroupPassword?.(group, asRoot) ?? false) || device.typeAheadOnTerminal === undefined) return null;
  const typed: string[] = [];
  const ask = (prompt: string): InteractionStep => ({
    kind: 'password', prompt, validate: (answer) => { typed.push(answer); return { valid: true }; },
  });
  const agreed = (): boolean => typed.at(-1) === typed.at(-2);
  return [
    { kind: 'output', lines: [`Changing the password for group ${group}`] },
    { kind: 'label', name: 'gpasswd-ask' },
    ask('New Password: '),
    ask('Re-enter new password: '),
    { kind: 'branch', to: () => (agreed() || typed.length === 2 * ATTEMPTS ? 'gpasswd-run' : null) },
    { kind: 'output', lines: ["They don't match; try again"] },
    { kind: 'branch', to: () => 'gpasswd-ask' },
    { kind: 'label', name: 'gpasswd-run' },
    {
      kind: 'run',
      run: async (rt) => {
        device.typeAheadOnTerminal?.(typed);
        const result = await rt.exec(commandLine);
        if (result !== '') rt.output(result);
      },
    },
  ];
}
