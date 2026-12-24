import { formatPrintf, type NumericFault, type PrintfDialect } from '@/bash/runtime/Printf';
import { quoteFilename } from '../tty/GnuQuoting';
import { Streams, docsResult, quoteLocale, usageFailure, type CoreutilsRun } from './CoreutilsKit';

const FAULTS: Readonly<Record<NumericFault, string>> = {
  'not-a-number': 'expected a numeric value',
  'trailing-text': 'value not completely converted',
  'out-of-range': 'Numerical result out of range',
};

const FLAG_REFUSALS: Readonly<Record<string, string>> = { "'": 'aAceEosxX', '#': 'cdisu', 0: 'cs' };

const WHOLE_ESCAPES = /^(?:[^\\]|\\[^xuU]|\\x[0-9a-fA-F]|\\u[0-9a-fA-F]{4}|\\U[0-9a-fA-F]{8}|\\$)*/;

const COREUTILS_PRINTF: PrintfDialect = {
  formatEscapes: 'gnu-printf-format',
  argumentEscapes: 'printf-b',
  conversions: 'diouxXcsbqfFeEgGaA',
  timeFormats: false,
  paddedEscapes: false,
  emptyCharacter: '\0',
  numericFault: (argument, fault) => ({ message: `${quoteLocale(argument)}: ${FAULTS[fault]}`, status: 1 }),
  directiveFault: (directive) => ({ message: `${directive}: invalid conversion specification`, status: 1 }),
  brokenEscape: (literal) => {
    const at = WHOLE_ESCAPES.exec(literal)?.[0].length ?? 0;
    return at === literal.length ? null : { at, reason: 'missing hexadecimal number in escape' };
  },
  digitlessEscape: () => null,
  quoteWord: quoteFilename,
  ignoredArguments: (first) => `warning: ignoring excess arguments, starting with ${quoteLocale(first)}`,
  allowsConversion: (flags, hasPrecision, conversion) => !(hasPrecision && conversion === 'c')
    && ![...flags].some((flag) => FLAG_REFUSALS[flag]?.includes(conversion)),
};

export function runPrintf(args: readonly string[]): CoreutilsRun {
  if (args.length === 1 && args[0] === '--help') return docsResult('printf', 'help');
  if (args.length === 1 && args[0] === '--version') return docsResult('printf', 'version');
  const words = args[0] === '--' ? args.slice(1) : args;
  if (words.length === 0) return usageFailure('printf', 'printf: missing operand');
  const streams = new Streams();
  const { output, status, errors } = formatPrintf(words[0], words.slice(1), undefined, COREUTILS_PRINTF);
  streams.stdout(output);
  for (const error of errors) streams.stderr(`printf: ${error}\n`);
  return status === 0 ? streams.result() : { ...streams.result(), exitCode: status };
}
