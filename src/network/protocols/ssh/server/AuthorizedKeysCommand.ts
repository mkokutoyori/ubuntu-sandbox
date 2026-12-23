export const AUTHORIZED_KEYS_COMMAND = 'AuthorizedKeysCommand';

export interface AuthorizedKeysCommandRequest {
  readonly command: string | null;
  readonly runAs: string | null;
  readonly account: { readonly name: string; readonly uid: number; readonly home: string };
  readonly key: { readonly type: string; readonly material: string; readonly fingerprint: string };
}

export interface AuthorizedKeysCommandHost {
  words(commandLine: string): readonly string[] | null;
  accountExists(name: string): boolean;
  programExists(path: string): boolean;
  unsafePath(path: string): { readonly path: string; readonly subject: 'file' | 'directory' } | null;
  run(words: readonly string[], user: string): { readonly output: string; readonly status: number };
  log(level: 'error' | 'info', text: string): void;
}

export function keysFromCommand(request: AuthorizedKeysCommandRequest, host: AuthorizedKeysCommandHost): string | null {
  const refuse = (text: string, level: 'error' | 'info' = 'error'): null => {
    host.log(level, text);
    return null;
  };
  const { command, account, key } = request;
  if (command === null) return null;
  if (request.runAs === null) return refuse(`No user for ${AUTHORIZED_KEYS_COMMAND} specified, skipping`);
  const runAs = request.runAs.replace(/%([u%])/g, (_whole, token: string) => (token === 'u' ? account.name : '%'));
  if (!host.accountExists(runAs)) return refuse(`${AUTHORIZED_KEYS_COMMAND}User "${runAs}" not found: Success`);
  const words = host.words(command);
  if (words === null) return refuse(`${AUTHORIZED_KEYS_COMMAND} "${command}" contains invalid quotes`);
  if (words.length === 0) return refuse(`${AUTHORIZED_KEYS_COMMAND} "${command}" yielded no arguments`);
  const tokens: Readonly<Record<string, string>> = {
    U: String(account.uid), u: account.name, h: account.home, t: key.type, f: key.fingerprint, k: key.material, '%': '%',
  };
  const [program, ...rest] = words;
  const expanded = rest.length === 0 ? [account.name]
    : rest.map((word) => word.replace(/%([Uuhtfk%])/g, (_whole, token: string) => tokens[token]));
  if (!program.startsWith('/')) return refuse(`${AUTHORIZED_KEYS_COMMAND} path is not absolute`);
  if (!host.programExists(program)) {
    return refuse(`Could not stat ${AUTHORIZED_KEYS_COMMAND} "${program}": No such file or directory`);
  }
  const unsafe = host.unsafePath(program);
  if (unsafe !== null) {
    return refuse(`Unsafe ${AUTHORIZED_KEYS_COMMAND} "${program}": bad ownership or modes for ${unsafe.subject} ${unsafe.path}`);
  }
  const ran = host.run([program, ...expanded], runAs);
  if (ran.status !== 0) {
    return refuse(`${AUTHORIZED_KEYS_COMMAND} ${[program, ...expanded].join(' ')} failed, status ${ran.status}`, 'info');
  }
  return ran.output;
}
