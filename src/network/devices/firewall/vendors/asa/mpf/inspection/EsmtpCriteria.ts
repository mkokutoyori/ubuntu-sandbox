import type { WordCursor } from '../../acl/WordCursor';
import { renderPattern, type AsaPatterns, type PatternReference } from './AsaPatterns';
import { beyond, keywordOf, keywordsUntilEnd, parsePattern, parseThreshold, type Criterion, type Decision } from './InspectCriteria';

export interface MeasuredPart { length: number; longest: number; settled: boolean }

export interface EsmtpFacts {
  readonly command?: { readonly verb?: string; readonly length: number; readonly complete: boolean };
  readonly recipients?: number;
  readonly refusedRecipients?: number;
  readonly sender?: string;
  readonly parameter?: string;
  readonly header?: MeasuredPart & { readonly destinations: number };
  readonly body?: MeasuredPart;
  readonly mime?: { readonly encoding?: string; readonly filename?: string; readonly type?: string };
}

type EsmtpCriterion = Criterion<EsmtpFacts>;

const VERBS = ['auth', 'data', 'ehlo', 'etrn', 'helo', 'help', 'mail', 'noop', 'quit', 'rcpt', 'rset', 'saml', 'soml', 'vrfy'] as const;
const PARAMETERS = { '8bitmime': '8BITMIME', auth: 'AUTH', binaryname: 'BINARYMIME', checkpoint: 'CHECKPOINT', dsn: 'DSN', etrn: 'ETRN', pipelining: 'PIPELINING', size: 'SIZE', vrfy: 'VRFY' } as const;
const KNOWN_PARAMETERS: readonly string[] = Object.values(PARAMETERS);
const PARAMETER_NAMES = ['8bitmime', 'auth', 'binaryname', 'checkpoint', 'dsn', 'etrn', 'others', 'pipelining', 'size', 'vrfy'] as const;
const ENCODINGS = ['7bit', '8bit', 'base64', 'binary', 'others', 'quoted-printable'] as const;

const criterion = (
  words: string, kind: string, decide: (facts: EsmtpFacts) => Decision, patterns: readonly PatternReference[] = [],
): EsmtpCriterion => ({ words, kind, rank: 0, patterns, decide });

const measured = (words: WordCursor, part: 'body' | 'header'): EsmtpCriterion => {
  const line = words.accept('line');
  words.expect('length');
  const limit = parseThreshold(words);
  return criterion(`${part} ${line ? 'line ' : ''}length gt ${limit}`, part, (facts) => {
    const found = facts[part];
    return found === undefined ? undefined : beyond(line ? found.longest : found.length, limit, found.settled);
  });
};

function parseCommand(words: WordCursor): EsmtpCriterion {
  switch (words.require(keywordOf(['verb', 'line', 'RCPT'] as const))) {
    case 'verb': {
      const verbs = keywordsUntilEnd(words, VERBS);
      return criterion(`cmd verb ${verbs.join(' ')}`, 'cmd verb', ({ command }) => (
        command?.verb === undefined ? undefined : verbs.some((each) => each === command.verb?.toLowerCase())));
    }
    case 'line': {
      words.expect('length');
      const limit = parseThreshold(words);
      return criterion(`cmd line length gt ${limit}`, 'cmd line', ({ command }) => (command === undefined ? undefined : beyond(command.length, limit, command.complete)));
    }
    default: {
      words.expect('count');
      const limit = parseThreshold(words);
      return criterion(`cmd RCPT count gt ${limit}`, 'cmd RCPT', ({ recipients }) => (recipients === undefined ? undefined : recipients > limit));
    }
  }
}

function parseMime(words: WordCursor, patterns: AsaPatterns): EsmtpCriterion {
  const kind = words.require((word) => keywordOf(['encoding', 'filename', 'filetype'] as const)(word));
  if (kind === 'encoding') {
    const chosen = keywordsUntilEnd(words, ENCODINGS);
    return criterion(`mime encoding ${chosen.join(' ')}`, 'mime', ({ mime }) => {
      const used = mime?.encoding?.toLowerCase();
      return used === undefined ? undefined : chosen.some((each) => (each === 'others' ? !(ENCODINGS as readonly string[]).includes(used) : each === used));
    });
  }
  if (kind === 'filename') {
    words.expect('length');
    const limit = parseThreshold(words);
    return criterion(`mime filename length gt ${limit}`, 'mime', ({ mime }) => (mime?.filename === undefined ? undefined : mime.filename.length > limit));
  }
  const reference = parsePattern(words, patterns);
  return criterion(`mime filetype ${renderPattern(reference)}`, 'mime', ({ mime }) => (mime?.type === undefined ? undefined : patterns.matches(reference, mime.type)), [reference]);
}

export function parseEsmtpCriterion(words: WordCursor, patterns: AsaPatterns): Criterion {
  const subject = words.require((word) => (
    word === 'MIME' ? 'mime' as const : keywordOf(['body', 'cmd', 'ehlo-reply-parameter', 'header', 'invalid-recipients', 'mime', 'sender-address'] as const)(word)));
  switch (subject) {
    case 'cmd': return parseCommand(words);
    case 'mime': return parseMime(words, patterns);
    case 'body': return measured(words, 'body');
    case 'header': {
      if (!words.accept('to-fields')) return measured(words, 'header');
      words.expect('count');
      const limit = parseThreshold(words);
      return criterion(`header to-fields count gt ${limit}`, 'header', ({ header }) => (header === undefined ? undefined : beyond(header.destinations, limit, header.settled)));
    }
    case 'invalid-recipients': {
      words.expect('count');
      const limit = parseThreshold(words);
      return criterion(`invalid-recipients count gt ${limit}`, 'invalid-recipients', ({ refusedRecipients }) => (refusedRecipients === undefined ? undefined : refusedRecipients > limit));
    }
    case 'ehlo-reply-parameter': {
      const chosen = keywordsUntilEnd(words, PARAMETER_NAMES);
      return criterion(`ehlo-reply-parameter ${chosen.join(' ')}`, 'ehlo-reply-parameter', ({ parameter }) => (
        parameter === undefined ? undefined : chosen.some((each) => (each === 'others' ? !KNOWN_PARAMETERS.includes(parameter) : PARAMETERS[each] === parameter))));
    }
    default: {
      if (words.accept('length')) {
        const limit = parseThreshold(words);
        return criterion(`sender-address length gt ${limit}`, 'sender-address', ({ sender }) => (sender === undefined ? undefined : sender.length > limit));
      }
      const reference = parsePattern(words, patterns);
      return criterion(`sender-address ${renderPattern(reference)}`, 'sender-address', ({ sender }) => (sender === undefined ? undefined : patterns.matches(reference, sender)), [reference]);
    }
  }
}
