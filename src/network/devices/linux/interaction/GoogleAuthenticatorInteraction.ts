import type { InteractionRuntime, InteractionStep } from '@/shell/interaction/CommandInteraction';

export interface EnrolmentDialogue {
  readonly prompt: string | null;
  answer(text: string | null): void;
  takeScreen(): { readonly text: string; readonly diagnostic: string };
}

export interface EnrolmentPlannerDevice {
  beginOtpEnrolment?(args: readonly string[]): EnrolmentDialogue;
}

const SHELL_SYNTAX = /[|;&<>`$(){}]/;

export function googleAuthenticatorSteps(commandLine: string, words: readonly string[], device: EnrolmentPlannerDevice): InteractionStep[] | null {
  if (SHELL_SYNTAX.test(commandLine) || device.beginOtpEnrolment === undefined) return null;
  const dialogue = device.beginOtpEnrolment(words.slice(1));
  const lastLine = (): string => (dialogue.prompt ?? '').slice((dialogue.prompt ?? '').lastIndexOf('\n') + 1);
  const show = (rt: InteractionRuntime): void => {
    const { text, diagnostic } = dialogue.takeScreen();
    const asked = dialogue.prompt ?? '';
    const shown = `${text}${diagnostic}${asked.slice(0, asked.length - lastLine().length)}`.replace(/\n$/, '');
    if (shown !== '') rt.output(shown);
  };
  return [
    { kind: 'label', name: 'otp-ask' },
    { kind: 'run', run: async (rt) => show(rt) },
    { kind: 'branch', to: () => (dialogue.prompt === null ? 'otp-end' : null) },
    { kind: 'text', get prompt(): string { return lastLine(); }, allowEmpty: true, storeAs: 'otp_answer' },
    { kind: 'run', run: async (rt) => dialogue.answer(rt.values.get('otp_answer') ?? '') },
    { kind: 'branch', to: () => 'otp-ask' },
    { kind: 'label', name: 'otp-end' },
  ];
}
