import type { InteractionStep } from '@/shell/interaction/CommandInteraction';
import {
  agentBanner, agentIdentityList, agentOpening, chosenIdentity, readableIdentity,
  type PolkitDecision, type PolkitIdentity, type PolkitQuestion,
} from '../polkit/Polkit';

export interface PolkitChallenge {
  readonly questions: ReadonlyArray<PolkitQuestion & { readonly decisive: boolean }>;
  readonly identities: readonly PolkitIdentity[];
  alreadyGranted(action: string, granted: ReadonlySet<string>): boolean;
}

export interface PolkitDevice {
  polkitChallengeFor?(commands: ReadonlyArray<readonly string[]>): PolkitChallenge | null;
  authenticateForPolkit?(account: string, password: string): boolean;
  decidePolkitQuestion?(decision: PolkitDecision): void;
}

let dialogueCounter = 0;

export function polkitSteps(device: PolkitDevice, challenge: PolkitChallenge): InteractionStep[] {
  const dialogue = `polkit-${dialogueCounter++}`;
  const { identities } = challenge;
  const granted = new Set<string>();
  const over = `${dialogue}-over`;
  let identity: PolkitIdentity | null = identities[0];
  let closing: string[] = [];
  const decide = (decision: PolkitDecision): void => device.decidePolkitQuestion?.(decision);
  const steps = challenge.questions.flatMap((question, index): InteractionStep[] => {
    const next = `${dialogue}-${index}`;
    const refused = question.decisive ? over : next;
    let decision: PolkitDecision = 'denied';
    const whoAnswers: InteractionStep[] = identities.length === 1
      ? [{ kind: 'output', lines: [`Authenticating as: ${readableIdentity(identities[0])}`] }]
      : [
        { kind: 'output', lines: agentIdentityList(identities) },
        {
          kind: 'text', allowEmpty: true, prompt: `Choose identity to authenticate as (1-${identities.length}): `,
          validate: (answer) => {
            identity = chosenIdentity(identities, answer);
            if (identity === null) {
              decide('denied');
              closing = [`Invalid response \`${answer}'.`, agentBanner('AUTHENTICATION CANCELED')];
            }
            return { valid: true };
          },
        },
        { kind: 'branch', to: () => (identity === null ? `${next}-closing` : null) },
      ];
    return [
      {
        kind: 'branch',
        to: () => {
          if (!challenge.alreadyGranted(question.action, granted)) return null;
          decide('granted');
          return next;
        },
      },
      { kind: 'output', lines: agentOpening(question) },
      ...whoAnswers,
      {
        kind: 'password', prompt: 'Password: ',
        validate: (password) => {
          decision = identity !== null && device.authenticateForPolkit?.(identity.name, password) === true ? 'granted' : 'denied';
          if (decision === 'granted') granted.add(question.action);
          decide(decision);
          closing = [agentBanner(`AUTHENTICATION ${decision === 'granted' ? 'COMPLETE' : 'FAILED'}`)];
          return { valid: true };
        },
      },
      { kind: 'label', name: `${next}-closing` },
      { kind: 'output', get lines(): string[] { return closing; } },
      { kind: 'branch', to: () => (decision === 'granted' ? next : refused) },
      { kind: 'label', name: next },
    ];
  });
  return [...steps, { kind: 'label', name: over }];
}
