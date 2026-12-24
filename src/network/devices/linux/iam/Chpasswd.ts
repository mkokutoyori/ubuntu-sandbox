import { hashPassword } from '@/crypto/passwords';
import { batchPasswordRequest, shaRounds, type BatchPasswordResult } from './BatchPasswordOptions';

const PROGRAM = 'chpasswd';

export interface ChpasswdHost {
  readonly callerIsRoot: boolean;
  readonly today: number;
  directoryExists(path: string): boolean;
  readFile(path: string): string | null;
  writeFile(path: string, content: string): void;
  userExists(name: string): boolean;
  changeThroughPam(name: string, password: string): string | null;
  storeHash(name: string, hash: string): void;
}

export type ChpasswdResult = BatchPasswordResult;

const failure = (...lines: string[]): ChpasswdResult => ({ output: '', stderr: lines.join('\n'), exitCode: 1 });

interface AccountStore {
  userExists(name: string): boolean;
  change(changes: ReadonlyMap<string, string>): void;
}

function accountsUnder(host: ChpasswdHost, root: string): AccountStore | null {
  if (root === '') return { userExists: (name) => host.userExists(name), change: (changes) => changes.forEach((hash, name) => host.storeHash(name, hash)) };
  const passwd = host.readFile(`${root}/etc/passwd`);
  if (passwd === null) return null;
  const names = new Set(passwd.split('\n').map((line) => line.split(':')[0]));
  const shadowPath = `${root}/etc/shadow`;
  return {
    userExists: (name) => name !== '' && names.has(name),
    change: (changes) => {
      const lines = (host.readFile(shadowPath) ?? '').split('\n').filter((line) => line !== '');
      const kept = lines.map((line) => {
        const fields = line.split(':');
        const hash = changes.get(fields[0]);
        return hash === undefined ? line : [fields[0], hash, String(host.today), ...fields.slice(3)].join(':');
      });
      const known = new Set(lines.map((line) => line.split(':')[0]));
      const added = [...changes].filter(([name]) => !known.has(name)).map(([name, hash]) => `${name}:${hash}:${host.today}:0:99999:7:::`);
      host.writeFile(shadowPath, [...kept, ...added].map((line) => `${line}\n`).join(''));
    },
  };
}

export function runChpasswd(host: ChpasswdHost, args: readonly string[], input: string): ChpasswdResult {
  const request = batchPasswordRequest(PROGRAM, (path) => host.directoryExists(path), args);
  if ('exitCode' in request) return request;
  const accounts = accountsUnder(host, request.root);
  const throughPam = request.throughPam && request.root === '';
  if (!throughPam && !host.callerIsRoot) {
    return failure(`${PROGRAM}: Permission denied.`, `${PROGRAM}: cannot lock /etc/passwd; try again later.`);
  }
  if (accounts === null) return failure(`${PROGRAM}: cannot open /etc/passwd`);
  const method = request.throughPam ? 'yescrypt' : request.method;
  const problems: string[] = [];
  const changes = new Map<string, string>();
  const lines = input.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  lines.forEach((text, index) => {
    const line = index + 1;
    const colon = text.indexOf(':');
    if (colon < 0) {
      problems.push(`${PROGRAM}: line ${line}: missing new password`);
      return;
    }
    const name = text.slice(0, colon);
    const password = text.slice(colon + 1);
    if (throughPam) {
      const error = host.changeThroughPam(name, password);
      if (error !== null) problems.push(`${PROGRAM}: (user ${name}) pam_chauthtok() failed, error:\n${error}`, `${PROGRAM}: (line ${line}, user ${name}) password not changed`);
    } else if (!accounts.userExists(name)) {
      problems.push(`${PROGRAM}: line ${line}: user '${name}' does not exist`);
    } else {
      changes.set(name, method === null ? password : hashPassword(password, { method, rounds: shaRounds(request.rounds) }));
    }
  });
  if (problems.length > 0) return failure(...problems, ...(throughPam ? [] : [`${PROGRAM}: error detected, changes ignored`]));
  accounts.change(changes);
  return { output: '', stderr: '', exitCode: 0 };
}
