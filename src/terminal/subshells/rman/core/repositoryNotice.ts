import { RMAN_REPOSITORY_NOTICE } from './RmanMessages';

const SET_EXECUTION = 'executing command: SET ';

export const SET_ARCHIVELOG_DESTINATION_LINE = `${SET_EXECUTION}ARCHIVELOG DESTINATION`;
export const SET_BACKUP_COPIES_LINE = `${SET_EXECUTION}BACKUP COPIES`;
export const SET_COMPRESSION_LINE = `${SET_EXECUTION}compression`;
export const SET_ENCRYPTION_LINE = `${SET_EXECUTION}encryption`;
export const SET_MAX_CORRUPT_LINE = `${SET_EXECUTION}MAX CORRUPT`;

const REPOSITORY_READING_LINES: ReadonlySet<string> = new Set([
  SET_ARCHIVELOG_DESTINATION_LINE, SET_BACKUP_COPIES_LINE, SET_COMPRESSION_LINE, SET_ENCRYPTION_LINE, SET_MAX_CORRUPT_LINE,
]);

export function readsRepositoryWhileSetting(lines: readonly string[]): boolean {
  return lines.some(line => REPOSITORY_READING_LINES.has(line));
}

function endOfLeadingSettings(lines: readonly string[]): number {
  let position = 0;
  while (lines[position]?.startsWith(SET_EXECUTION)) position += lines[position + 1] === '' ? 2 : 1;
  return position;
}

export function repositoryNoticeInPlace(lines: readonly string[]): string[] {
  const announcedAt = lines.indexOf(RMAN_REPOSITORY_NOTICE);
  if (announcedAt === -1) return [...lines];
  const others = lines.filter((_, position) => position !== announcedAt);
  const earliest = Math.max(announcedAt, endOfLeadingSettings(others));
  const readAt = others.findIndex(line => REPOSITORY_READING_LINES.has(line));
  const place = readAt !== -1 && readAt < earliest ? readAt + 1 : earliest;
  return [...others.slice(0, place), RMAN_REPOSITORY_NOTICE, ...others.slice(place)];
}
