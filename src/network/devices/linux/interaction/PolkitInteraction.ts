import type { InteractionStep } from '@/shell/interaction/CommandInteraction';
import type { PolkitRequest } from '../polkit/PolkitAuthority';

export interface PolkitDialogue {
  administrators(): readonly string[];
  readableName(user: string): string;
  keepsAuthorizations(request: PolkitRequest): boolean;
  remembers(action: string): boolean;
  authenticate(user: string, password: string): boolean;
  conclude(request: PolkitRequest, authenticated: boolean): void;
}

const inRed = (text: string): string => `\x1b[1;31m${text}\x1b[0m`;

let dialogues = 0;

function requestSteps(request: PolkitRequest, dialogue: PolkitDialogue): InteractionStep[] {
  const administrators = dialogue.administrators();
  const end = `polkit-${dialogues++}`;
  const choice = `${end}-identity`;
  let identity: string | null = administrators.length === 1 ? administrators[0] : null;
  let accepted = false;
  const identitySteps: InteractionStep[] = administrators.length === 1
    ? [{ kind: 'output', lines: [`Authenticating as: ${dialogue.readableName(administrators[0])}`] }]
    : [
      {
        kind: 'output',
        lines: ['Multiple identities can be used for authentication:', ...administrators.map((name, index) => ` ${index + 1}.  ${dialogue.readableName(name)}`)],
      },
      {
        kind: 'text',
        prompt: `Choose identity to authenticate as (1-${administrators.length}): `,
        allowEmpty: true,
        storeAs: choice,
        validate: (typed) => {
          identity = /^\s*\d+$/.test(typed) ? administrators[Number(typed) - 1] ?? null : null;
          return { valid: true };
        },
      },
      {
        kind: 'run',
        run: async (rt) => {
          if (identity !== null) return;
          dialogue.conclude(request, false);
          rt.output(`Invalid response \`${rt.values.get(choice) ?? ''}'.\n${inRed('==== AUTHENTICATION CANCELED ===')}`);
        },
      },
      { kind: 'branch', to: () => (identity === null ? end : null) },
    ];
  return [
    { kind: 'branch', to: () => (dialogue.keepsAuthorizations(request) && dialogue.remembers(request.action) ? end : null) },
    { kind: 'output', lines: [inRed(`==== AUTHENTICATING FOR ${request.action} ===`), request.message] },
    ...identitySteps,
    {
      kind: 'password',
      prompt: 'Password:',
      validate: (password) => {
        accepted = dialogue.authenticate(identity!, password);
        dialogue.conclude(request, accepted);
        return { valid: true };
      },
    },
    {
      kind: 'output',
      get lines(): string[] {
        return accepted
          ? [inRed('==== AUTHENTICATION COMPLETE ===')]
          : ['polkit-agent-helper-1: pam_authenticate failed: Authentication failure', inRed('==== AUTHENTICATION FAILED ===')];
      },
    },
    { kind: 'label', name: end },
  ];
}

export function polkitSteps(requests: readonly PolkitRequest[], dialogue: PolkitDialogue): InteractionStep[] {
  return requests.flatMap((request) => requestSteps(request, dialogue));
}
