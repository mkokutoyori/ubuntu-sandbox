interface Described {
  readonly letter?: string;
  readonly names: readonly string[];
  readonly argument?: string;
  readonly text: string;
}

const SHORT_COLUMN = 2;
const LONG_COLUMN = 6;
const TEXT_COLUMN = 29;
const USAGE_INDENT = 12;
const RIGHT_MARGIN = 79;

const MAIL_OPTIONS: readonly Described[] = [
  { letter: 'a', names: ['append'], argument: 'HEADER: VALUE', text: 'append given header to the message being sent' },
  { letter: 'A', names: ['attach'], argument: 'FILE', text: 'attach FILE' },
  { names: ['[no-]alternative'], text: 'force multipart/alternative content type' },
  { names: ['attach-fd'], argument: 'FD', text: 'attach from file descriptor FD' },
  { names: ['content-filename'], argument: 'NAME', text: 'set the Content-Disposition filename parameter for the next --attach option' },
  { names: ['content-name'], argument: 'NAME', text: 'set the Content-Type name parameter for the next --attach option' },
  { names: ['content-type'], argument: 'TYPE', text: 'set content type for subsequent --attach options' },
  { letter: 'e', names: ['exist'], text: 'return true if mail exists' },
  { letter: 'E', names: ['exec'], argument: 'COMMAND', text: 'execute COMMAND' },
  { names: ['encoding'], argument: 'NAME', text: 'set encoding for subsequent --attach options' },
  { letter: 'F', names: ['byname'], text: 'save messages according to sender' },
  { letter: 'H', names: ['headers'], text: 'write a header summary and exit' },
  { letter: 'i', names: ['ignore'], text: 'ignore interrupts' },
  { letter: 'M', names: ['[no-]mime'], text: 'compose MIME messages' },
  { letter: 'n', names: ['norc'], text: 'do not read the system mailrc file' },
  { letter: 'N', names: ['nosum'], text: 'do not display initial header summary' },
  { letter: 'p', names: ['print', 'read'], text: 'print all mail to standard output' },
  { letter: 'q', names: ['quit'], text: 'cause interrupts to terminate program' },
  { letter: 'r', names: ['return-address'], argument: 'ADDRESS', text: 'use address as the return address when sending mail' },
  { letter: 's', names: ['subject'], argument: 'SUBJ', text: 'send a message with the given SUBJECT' },
  { names: ['[no-]skip-empty-attachments'], text: 'skip attachments with empty body' },
  { letter: 't', names: ['to'], text: 'read recipients from the message header' },
  { letter: 'u', names: ['user'], argument: 'USER', text: "operate on USER's mailbox" },
];

const OTHER_GROUPS: ReadonlyArray<readonly [string, readonly Described[]]> = [
  ['Global debugging settings', [
    { names: ['debug-level'], argument: 'LEVEL', text: 'set Mailutils debugging level' },
    { names: ['[no-]debug-line-info'], text: 'show source info with debugging messages' },
  ]],
  ['Configuration handling', [
    { names: ['config-file'], argument: 'FILE', text: 'load this configuration file; implies --no-config' },
    { names: ['config-lint'], text: 'check configuration file syntax and exit' },
    { names: ['config-verbose'], text: 'verbosely log parsing of the configuration files' },
    { names: ['no-config'], text: 'do not load site and user configuration files' },
    { names: ['no-site-config'], text: 'do not load site-wide configuration file' },
    { names: ['no-user-config'], text: 'do not load user configuration file' },
    { names: ['set'], argument: 'PARAM=VALUE', text: 'set configuration parameter' },
  ]],
  ['Informational options', [
    { names: ['config-help'], text: 'show configuration file summary' },
    { names: ['show-config-options'], text: 'show compilation options' },
  ]],
  ['', [
    { letter: '?', names: ['help'], text: 'give this help list' },
    { names: ['usage'], text: 'give a short usage message' },
    { letter: 'V', names: ['version'], text: 'print program version' },
  ]],
];

const ARGUMENT_FORMS = ['[address...]', '[OPTION...] [file]', '--file [OPTION...] [file]', '--file=file [OPTION...]'];

function wrapped(text: string, start: string, indent: number): string {
  const lines: string[] = [];
  let line = start;
  for (const word of text.split(' ')) {
    const separator = line.trim() === '' || line.length === indent || line === start ? '' : ' ';
    if (separator !== '' && line.length + separator.length + word.length > RIGHT_MARGIN) {
      lines.push(line);
      line = `${' '.repeat(indent)}${word}`;
    } else line += separator + word;
  }
  return [...lines, line].map((each) => `${each}\n`).join('');
}

function describe({ letter, names, argument, text }: Described): string {
  const long = names.map((name) => `--${name}`).join(', ');
  const head = `${letter === undefined ? ' '.repeat(LONG_COLUMN) : `${' '.repeat(SHORT_COLUMN)}-${letter}, `}${long}${argument === undefined ? '' : `=${argument}`}`;
  return head.length >= TEXT_COLUMN ? `${head}\n${wrapped(text, ' '.repeat(TEXT_COLUMN), TEXT_COLUMN)}` : wrapped(text, head.padEnd(TEXT_COLUMN), TEXT_COLUMN);
}

const usageForms = (first: string): string => ARGUMENT_FORMS
  .map((form, index) => (index === 0 ? `Usage: mail ${first} ${form}\n` : `  or:  mail [OPTION...] ${form}\n`)).join('');

export const MAIL_HELP = [
  usageForms('[OPTION...]'),
  'GNU mail -- process mail messages.\n',
  wrapped('If -f or --file is given, mail operates on the mailbox named by the first argument, or the user\'s mbox, if no argument given.', '', 0),
  '\n',
  ...MAIL_OPTIONS.map(describe),
  ...OTHER_GROUPS.flatMap(([title, options]) => [title === '' ? '\n' : `\n ${title}\n`, ...options.map(describe)]),
  '\n',
  wrapped('Mandatory or optional arguments to long options are also mandatory or optional for any corresponding short options.', '', 0),
  '\nReport bugs to <bug-mailutils@gnu.org>.\nGNU Mailutils home page: <http://mailutils.org>\nGeneral help using GNU software: <http://www.gnu.org/gethelp/>\n',
].join('');

function shortUsage(): string {
  const all = [...MAIL_OPTIONS, ...OTHER_GROUPS.flatMap(([, options]) => options)];
  const order = (left: string, right: string): number => {
    const [leftIsLetter, rightIsLetter] = [left, right].map((letter) => /[a-z]/i.test(letter));
    if (leftIsLetter !== rightIsLetter) return leftIsLetter ? -1 : 1;
    return left.toLowerCase().charCodeAt(0) - right.toLowerCase().charCodeAt(0) || (left === left.toUpperCase() ? 1 : -1);
  };
  const short = all.filter(({ letter }) => letter !== undefined).sort((left, right) => order(left.letter!, right.letter!));
  const long = all.flatMap(({ names, argument }) => names.map((name) => ({ name, argument, key: name.replace('[no-]', '') })))
    .sort((left, right) => (left.key < right.key ? -1 : 1));
  const words = [
    `[-${short.filter(({ argument }) => argument === undefined).map(({ letter }) => letter).join('')}]`,
    ...short.filter(({ argument }) => argument !== undefined).map(({ letter, argument }) => `[-${letter} ${argument}]`),
    ...long.map(({ name, argument }) => `[--${name}${argument === undefined ? '' : `=${argument}`}]`),
    ARGUMENT_FORMS[0],
  ];
  return wrapped(words.join(' '), 'Usage: mail ', USAGE_INDENT);
}

export const MAIL_USAGE = shortUsage() + usageForms('').split('\n').slice(1).join('\n');

export const MAIL_VERSION_NOTICE = [
  'mail (GNU Mailutils) 3.14',
  'Copyright (C) 2007-2022 Free Software Foundation, inc.',
  '',
  'License GPLv3+: GNU GPL version 3 or later <http://gnu.org/licenses/gpl.html>',
  'This is free software: you are free to change and redistribute it.',
  'There is NO WARRANTY, to the extent permitted by law.',
  '', '',
].join('\n');
