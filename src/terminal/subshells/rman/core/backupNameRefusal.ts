import { rmanLexemes } from '../grammar/RmanLexer';
import { containerDatabaseNamed } from './pluggableName';

export interface BackupNameRefusal {
  readonly kind: 'container' | 'channel';
  readonly name: string | null;
}

const NAMES: ReadonlySet<string> = new Set(['identifier', 'double-quoted-string', 'single-quoted-string']);

export function backupNameRefusal(statement: string, allocatedChannels: ReadonlySet<string>): BackupNameRefusal | null {
  const tokens = rmanLexemes(statement).flatMap(lexeme => ('name' in lexeme ? [lexeme] : []));
  if (tokens[0]?.name !== 'backup') return null;
  const container = containerDatabaseNamed(statement);
  if (container !== null) return { kind: 'container', name: container.name };
  if (!['database', 'tablespace', 'datafile'].includes(tokens[1]?.name)) return null;
  const named = tokens.find((token, at) => tokens[at - 1]?.name === 'channel' && NAMES.has(token.name));
  const channel = named?.text.replace(/^(['"])(.*)\1$/, '$2').toUpperCase();
  return channel === undefined || allocatedChannels.has(channel) ? null : { kind: 'channel', name: channel };
}
