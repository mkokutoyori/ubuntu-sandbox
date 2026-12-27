export function isJournalFollow(tokens: readonly string[]): boolean {
  return tokens[0] === 'journalctl' && (tokens.includes('-f') || tokens.includes('--follow'));
}

const POSITION_OPTIONS: ReadonlySet<string> = new Set(['-n', '--lines', '-c', '--cursor', '--after-cursor', '--cursor-file']);
const JOINED_POSITION_OPTION = /^(?:--(?:lines|cursor|after-cursor|cursor-file)=|-n\d+$|-c.)/;

export function followArguments(args: readonly string[]): string[] {
  const kept: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (token === '-f' || token === '--follow') continue;
    if (POSITION_OPTIONS.has(token)) {
      i++;
      continue;
    }
    if (JOINED_POSITION_OPTION.test(token)) continue;
    kept.push(token);
  }
  return kept;
}

export function snapshotCommand(args: readonly string[]): string {
  const withoutFollow = args.filter((token) => token !== '-f' && token !== '--follow');
  const hasLines = args.some((token) => token === '-n' || token === '--lines' || token.startsWith('--lines=') || /^-n\d+$/.test(token));
  return ['journalctl', ...(hasLines ? [] : ['-n', '10']), ...withoutFollow].join(' ');
}
