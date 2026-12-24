import type { LinePrompt } from './CredentialRequest';

export interface ContinueRequest {
  readonly caption: string;
  readonly query: string;
}

const CHOICES = '[Y] Yes  [N] No  [S] Suspend  [?] Help (default is "Y"): ';
const CHOICE_HELP = [
  'Y - Continue with only the next step of the operation.',
  'N - Skip this operation and proceed with the next operation.',
  'S - Pause the current pipeline and return to the command prompt. Type "exit" to resume the pipeline.',
].join('\n');

export async function askToContinue(request: ContinueRequest, prompt: LinePrompt): Promise<boolean | null> {
  let heading = `\n${request.caption}\n${request.query}\n`;
  for (;;) {
    const typed = await prompt(`${heading}${CHOICES}`, false);
    if (typed === null) return null;
    const answer = typed.trim().toLowerCase();
    if (answer === '' || answer === 'y' || answer === 'yes') return true;
    if (answer === 'n' || answer === 'no') return false;
    heading = answer === '?' ? `${CHOICE_HELP}\n` : '';
  }
}
