import type { InteractionRuntime, InteractionStep, InteractionValidation } from '@/shell/interaction/CommandInteraction';
import { MKSTORE_TOOL, mkstorePrompts } from '@/network/oracle-net/mkstore';
import { ORAPKI_TOOL, orapkiPrompts } from '@/network/oracle-net/orapki';
import {
  MISMATCHED_PASSWORDS, MISMATCHED_SECRETS, WALLET_PROMPTS, chosenPasswordRefusal, flag, toolBanner, type WalletHost,
} from '@/network/oracle-net/WalletTool';
import { shellQuote } from './ShellWords';

const SHELL_SYNTAX = /[|;&<>`$()]/;
const RETRIES = 2;

const TOOLS: Readonly<Record<string, { readonly tool: string; readonly prompts: (args: readonly string[], host: WalletHost) => string[] }>> = {
  orapki: { tool: ORAPKI_TOOL, prompts: orapkiPrompts },
  mkstore: { tool: MKSTORE_TOOL, prompts: mkstorePrompts },
};

const answerName = (index: number): string => `wallet_answer_${index}`;

function refusalOf(prompt: string, index: number, value: string, values: ReadonlyMap<string, string>): InteractionValidation {
  const repeated = values.get(answerName(index - 1));
  const problem = prompt === WALLET_PROMPTS.chosen ? chosenPasswordRefusal(value)
    : prompt === WALLET_PROMPTS.repeated && value !== repeated ? MISMATCHED_PASSWORDS
      : prompt === WALLET_PROMPTS.secretAgain && value !== repeated ? MISMATCHED_SECRETS : null;
  return problem === null ? { valid: true } : { valid: false, errorMessage: problem, maxRetries: prompt === WALLET_PROMPTS.chosen ? RETRIES : 0 };
}

export function walletSteps(commandLine: string, words: readonly string[], host: WalletHost | null): InteractionStep[] | null {
  if (host === null || SHELL_SYNTAX.test(commandLine)) return null;
  const [command, ...args] = words;
  const { tool, prompts } = TOOLS[command];
  const asked = prompts(args, host);
  if (asked.length === 0) return null;
  const banner = flag(args, '-nologo') ? [] : toolBanner(tool);
  const missingSecret = asked[0] === WALLET_PROMPTS.secret ? ['Your secret/Password is missing in the command line '] : [];
  return [
    { kind: 'output', lines: [...banner, ...missingSecret] },
    ...asked.map((prompt, index): InteractionStep => ({
      kind: 'password', prompt, storeAs: answerName(index), validate: (value, values) => refusalOf(prompt, index, value, values),
    })),
    {
      kind: 'run',
      run: async (rt: InteractionRuntime) => {
        const answers = asked.map((_, index) => `${rt.values.get(answerName(index)) ?? ''}\n`).join('');
        const result = await rt.exec(`printf '%s' ${shellQuote(answers)} | ${words.map(shellQuote).join(' ')}`);
        const last = asked[asked.length - 1];
        const at = result.lastIndexOf(last);
        const rest = at < 0 ? result : result.slice(at + last.length).replace(/^\n/, '');
        if (rest) rt.output(rest);
      },
    },
  ];
}
