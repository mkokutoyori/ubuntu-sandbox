interface AtAccountList {
  readFile(path: string): string | null;
}

export interface AtPermission {
  readonly allowed: boolean;
  readonly complaint: string;
}

function lookUp(files: AtAccountList, path: string, name: string): { readonly found: boolean; readonly complaint: string } | null {
  const text = files.readFile(path);
  if (text === null) return null;
  const complete = text === '' || text.endsWith('\n');
  const found = text.replace(/\n$/, '').split('\n').some((line) => line === name && line !== '');
  return { found, complaint: complete ? '' : `${path}: incomplete last line.\n` };
}

export function atPermission(caller: { readonly uid: number; readonly name: string }, files: AtAccountList): AtPermission {
  if (caller.uid === 0) return { allowed: true, complaint: '' };
  const allow = lookUp(files, '/etc/at.allow', caller.name);
  if (allow !== null) return { allowed: allow.found, complaint: allow.complaint };
  const deny = lookUp(files, '/etc/at.deny', caller.name);
  return { allowed: deny !== null && !deny.found, complaint: deny?.complaint ?? '' };
}

export const PACKAGED_AT_DENY = [
  'alias', 'backup', 'bin', 'daemon', 'ftp', 'games', 'gnats', 'guest',
  'irc', 'lp', 'mail', 'man', 'nobody', 'operator', 'proxy', 'qmaild',
  'qmaill', 'qmailp', 'qmailq', 'qmailr', 'qmails', 'sync', 'sys', 'www-data',
].join('\n') + '\n';
