import { rmanLexemes } from '../grammar/RmanLexer';

export interface BackupNameRefusal {
  readonly kind: 'pluggable' | 'channel';
  readonly name: string;
}

const NAMES: ReadonlySet<string> = new Set(['identifier', 'double-quoted-string', 'single-quoted-string']);

export function backupNameRefusal(statement: string, allocatedChannels: ReadonlySet<string>): BackupNameRefusal | null {
  const tokens = rmanLexemes(statement).flatMap(lexeme => ('name' in lexeme ? [lexeme] : []));
  if (tokens[0]?.name !== 'backup' || !['database', 'tablespace', 'datafile'].includes(tokens[1]?.name)) return null;
  const [, scope, first] = tokens;
  if (scope.name === 'database' && first?.name === 'identifier') return { kind: 'pluggable', name: first.text.toUpperCase() };
  const named = tokens.find((token, at) => tokens[at - 1]?.name === 'channel' && NAMES.has(token.name));
  const channel = named?.text.replace(/^(['"])(.*)\1$/, '$2').toUpperCase();
  return channel === undefined || allocatedChannels.has(channel) ? null : { kind: 'channel', name: channel };
}
