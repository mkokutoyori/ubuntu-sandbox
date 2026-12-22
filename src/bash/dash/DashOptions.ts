export const DASH_OPTION_LETTERS: Readonly<Record<string, string>> = {
  e: 'errexit', f: 'noglob', I: 'ignoreeof', i: 'interactive', m: 'monitor', n: 'noexec', s: 'stdin', x: 'xtrace', v: 'verbose',
  V: 'vi', E: 'emacs', C: 'noclobber', a: 'allexport', b: 'notify', u: 'nounset', p: 'privileged',
};

export const DASH_OPTION_NAMES: readonly string[] = [
  'errexit', 'noglob', 'ignoreeof', 'interactive', 'monitor', 'noexec', 'stdin', 'xtrace', 'verbose', 'vi', 'emacs', 'noclobber',
  'allexport', 'notify', 'nounset', 'privileged', 'nolog', 'debug',
];
