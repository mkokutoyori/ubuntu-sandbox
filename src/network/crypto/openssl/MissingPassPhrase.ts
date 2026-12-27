import { NO_PASS_PHRASE, PEM_PASS_PHRASE_UNREADABLE, printErrors, type QueuedError } from './OpenSslErrorQueue';
import type { OpenSslHost } from './OpenSslHost';
import { LIBRARY, namedError } from './namedErrors';

export const PEM_PROMPT = 'Enter PEM pass phrase:';
export const ENCODER_PROMPT = 'Enter pass phrase:';
export const TRADITIONAL_PROMPT = 'Enter pass phrase for PEM:';

const KEY_UNREADABLE = namedError(LIBRARY.pem, 'read key', 'PEM_ASN1_write_bio', '../crypto/pem/pem_lib.c', 357);
const [INTERRUPTED, DIALOGUE_FAILED] = NO_PASS_PHRASE;
const [, NO_PASSWORD, , NO_ENCRYPTION] = PEM_PASS_PHRASE_UNREADABLE;

const SUMMARIES: Readonly<Record<string, string>> = {
  rsa: 'unable to write key', dsa: 'unable to write key', ec: 'unable to write EC key', gendsa: 'unable to output generated key', genpkey: 'Error writing key',
};

const ENCODING_COMMANDS: ReadonlySet<string> = new Set(['rsa', 'dsa', 'ec']);

export const outputPrompt = (command: string, traditional: boolean): string =>
  (!ENCODING_COMMANDS.has(command) ? PEM_PROMPT : traditional || command !== 'rsa' ? TRADITIONAL_PROMPT : ENCODER_PROMPT);

export function missingOutputPassPhrase(host: OpenSslHost, command: string, traditional = false): string {
  const prompt = outputPrompt(command, traditional);
  const errors: readonly QueuedError[] = prompt === TRADITIONAL_PROMPT ? [INTERRUPTED, DIALOGUE_FAILED, KEY_UNREADABLE]
    : prompt === ENCODER_PROMPT ? [INTERRUPTED, DIALOGUE_FAILED, NO_ENCRYPTION]
      : traditional ? [INTERRUPTED, NO_PASSWORD, KEY_UNREADABLE] : PEM_PASS_PHRASE_UNREADABLE;
  const summary = SUMMARIES[command];
  return [prompt, ...(summary === undefined ? [] : [summary]), printErrors(host, errors)].join('\n');
}
