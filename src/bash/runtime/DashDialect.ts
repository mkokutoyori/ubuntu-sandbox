const BASH_ONLY_BUILTINS: ReadonlySet<string> = new Set([
  'bind', 'builtin', 'caller', 'compgen', 'complete', 'compopt', 'declare', 'dirs', 'disown', 'enable', 'help', 'let',
  'logout', 'mapfile', 'popd', 'pushd', 'readarray', 'shopt', 'source', 'suspend', 'typeset',
]);

const REWORDINGS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^exec: (.*): (?:command not found|not found)$/, 'exec: $1: not found'],
  [/^(.*): command not found$/, '$1: not found'],
  [/^(\S*\/\S*): No such file or directory$/, '$1: not found'],
  [/^(\S*\/\S*): Is a directory$/, '$1: Permission denied'],
  [/^(.*): unbound variable$/, '$1: parameter not set'],
  [/^(\w+): parameter null or not set$/, '$1: parameter not set or null'],
  [/^(\w+): readonly variable$/, '$1: is read only'],
  [/^(\w+): write error: .*$/, '$1: $1: I/O error'],
  [/^cd: (.*): (?:No such file or directory|Not a directory|Permission denied)$/, "cd: can't cd to $1"],
  [/^(unset|export|readonly): `([^'=]*)(?:=[^']*)?': not a valid identifier$/, '$1: $2: bad variable name'],
  [/^(?:\.: )?(\S+): file not found$/, '.: $1: not found'],
  [/^\.: (\S+): No such file or directory$/, '.: cannot open $1: No such file'],
  [/^exit: (.*): numeric argument required$/, 'exit: Illegal number: $1'],
  [/^(test|\[): (.*): integer expression expected$/, '$1: Illegal number: $2'],
  [/^\[: missing `\]'$/, '[: missing ]'],
  [/^local: can only be used in a function$/, 'local: not in a function'],
];

export function isMissingFromDash(name: string): boolean {
  return BASH_ONLY_BUILTINS.has(name);
}

export function dashWording(message: string): string {
  for (const [bash, dash] of REWORDINGS) if (bash.test(message)) return message.replace(bash, dash);
  return message;
}

export function dashRedirectFailure(direction: 'open' | 'create', bashMessage: string): string {
  const parsed = /^(?:bash: )?(.*): ([^:]+)$/.exec(bashMessage);
  if (parsed === null) return bashMessage;
  const [, path, reason] = parsed;
  if (reason === 'cannot overwrite existing file') return `cannot create ${path}: File exists`;
  const missing = direction === 'open' ? 'No such file' : 'Directory nonexistent';
  return `cannot ${direction} ${path}: ${reason === 'No such file or directory' ? missing : reason}`;
}
