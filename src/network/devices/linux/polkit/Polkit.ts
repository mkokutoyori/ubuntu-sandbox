export const INTERACTIVE_AUTHENTICATION_REQUIRED = 'Interactive authentication required.';
export const ACCESS_DENIED = 'Access denied';
export const POLKIT_ADMIN_GROUPS: readonly string[] = ['sudo', 'admin'];
export const POLKIT_PAM_SERVICE = 'polkit-1';
export const POLKIT_AGENT_TAG = 'polkit-agent-helper-1';

export type PolkitDecision = 'granted' | 'denied' | 'unasked';

export const refusalReason = (decision: PolkitDecision): string =>
  (decision === 'denied' ? ACCESS_DENIED : INTERACTIVE_AUTHENTICATION_REQUIRED);

export interface PolkitIdentity {
  readonly name: string;
  readonly gecos: string;
}

export interface PolkitQuestion {
  readonly action: string;
  readonly message: string;
}

const RED = '\x1b[1;31m';
const RESET = '\x1b[0m';

export const readableIdentity = ({ name, gecos }: PolkitIdentity): string =>
  (gecos === '' || gecos === name ? name : `${gecos} (${name})`);

export const agentBanner = (text: string): string => `${RED}==== ${text} ===${RESET}`;

export const agentOpening = (question: PolkitQuestion): string[] =>
  [agentBanner(`AUTHENTICATING FOR ${question.action}`), question.message];

export const agentIdentityList = (identities: readonly PolkitIdentity[]): string[] => [
  'Multiple identities can be used for authentication:',
  ...identities.map((identity, index) => ` ${index + 1}.  ${readableIdentity(identity)}`),
];

export function chosenIdentity(identities: readonly PolkitIdentity[], answer: string): PolkitIdentity | null {
  const typed = /^\s*[+-]?\d+$/.test(answer) ? Number(answer) : NaN;
  return identities[typed - 1] ?? null;
}
