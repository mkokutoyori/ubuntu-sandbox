import type { WordCursor } from '../../acl/WordCursor';
import { renderPattern, type AsaPatterns } from './AsaPatterns';
import { keywordOf, keywordsUntilEnd, parsePattern, type Criterion } from './InspectCriteria';

export interface FtpFacts { server?: string; user?: string; command?: { readonly verb: string; readonly file?: string } }

const REQUESTS = {
  appe: 'APPE', cdup: 'CDUP', dele: 'DELE', get: 'RETR', help: 'HELP', mkd: 'MKD', put: 'STOR', rmd: 'RMD', rnfr: 'RNFR', rnto: 'RNTO', site: 'SITE', stou: 'STOU',
} as const;

const REQUEST_NAMES = Object.keys(REQUESTS) as (keyof typeof REQUESTS)[];

const RANK = { server: 0, username: 1, 'request-command': 2, filename: 3, filetype: 4 } as const;

const extensionOf = (file: string): string => /\.[^./\\]+$/.exec(file)?.[0] ?? '';

const SUBJECT: Readonly<Record<'filename' | 'filetype' | 'server' | 'username', (facts: FtpFacts) => string | undefined>> = {
  server: ({ server }) => server,
  username: ({ user }) => user,
  filename: ({ command }) => command?.file,
  filetype: ({ command }) => (command?.file === undefined ? undefined : extensionOf(command.file)),
};

export function parseFtpCriterion(words: WordCursor, patterns: AsaPatterns): Criterion {
  const kind = words.require(keywordOf(['filename', 'filetype', 'request-command', 'server', 'username'] as const));
  if (kind === 'request-command') {
    const wanted = keywordsUntilEnd(words, REQUEST_NAMES);
    const verbs: readonly string[] = wanted.map((name) => REQUESTS[name]);
    const byCommand: Criterion<FtpFacts> = {
      words: `request-command ${wanted.join(' ')}`, kind, rank: RANK[kind], patterns: [], decide: ({ command }) => (command === undefined ? undefined : verbs.includes(command.verb)),
    };
    return byCommand;
  }
  const reference = parsePattern(words, patterns);
  const byText: Criterion<FtpFacts> = {
    words: `${kind} ${renderPattern(reference)}`, kind, rank: RANK[kind], patterns: [reference],
    decide: (facts) => { const text = SUBJECT[kind](facts); return text === undefined ? undefined : patterns.matches(reference, text); },
  };
  return byText;
}
