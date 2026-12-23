import { OPW_ERRORS, oracleError } from '../OracleConfig';
import { PasswordFile, passwordEntry, passwordVerifier, type PasswordFileEntry, type PasswordFileFormat } from './PasswordFile';
import { ORAPWD_USAGE } from './orapwdUsage';

export interface OrapwdHost {
  exists(path: string): boolean;
  read(path: string): string | null;
  write(path: string, content: string): boolean;
}

export interface OrapwdPrompt {
  readonly kind: 'password';
  readonly promptText: string;
}

export interface OrapwdReply {
  readonly lines: string[];
  readonly prompt: OrapwdPrompt | null;
  readonly exitCode: number;
}

type AdministrativeUser = 'SYS' | 'SYSBACKUP' | 'SYSDG' | 'SYSKM';

const EXIT_SUCCESS = 0;
const EXIT_USAGE = 1;
const EXIT_FAILURE = 255;
const KEYWORDS: ReadonlySet<string> = new Set(['file', 'password', 'entries', 'force', 'asm', 'dbuniquename', 'format', 'delete', 'input_file', 'sys', 'sysbackup', 'sysdg', 'syskm']);
const PRIVILEGES_OF: Readonly<Record<AdministrativeUser, readonly string[]>> = { SYS: ['SYSDBA', 'SYSOPER'], SYSBACKUP: ['SYSBACKUP'], SYSDG: ['SYSDG'], SYSKM: ['SYSKM'] };
const DIRECTORY_AUTHENTICATED = /^(external|global)\((.*)\)$/i;
const MINIMUM_LENGTH = 8;

function failure(line: string): OrapwdReply {
  return { lines: ['', line], prompt: null, exitCode: EXIT_FAILURE };
}

function usage(): OrapwdReply {
  return { lines: [...ORAPWD_USAGE], prompt: null, exitCode: EXIT_USAGE };
}

function complexityProblem(username: AdministrativeUser, password: string): string | null {
  if (password.length < MINIMUM_LENGTH) return `contain at least ${MINIMUM_LENGTH} characters`;
  if (!/[a-z]/i.test(password)) return 'contain at least 1 letter';
  if (!/\d/.test(password)) return 'contain at least 1 digit';
  if (password.toUpperCase().includes(username)) return 'not contain the username';
  if (password.includes('"')) return 'not contain double quotes';
  if (/^[a-z0-9]*$/i.test(password)) return 'contain at least 1 special character';
  return null;
}

function parseKeywords(args: readonly string[]): ReadonlyMap<string, string> | null {
  const values = new Map<string, string>();
  for (const arg of args) {
    const equals = arg.indexOf('=');
    const keyword = arg.slice(0, Math.max(equals, 0)).toLowerCase();
    if (!KEYWORDS.has(keyword)) return null;
    values.set(keyword, arg.slice(equals + 1));
  }
  return values;
}

export class Orapwd {
  private readonly values: ReadonlyMap<string, string> | null;
  private readonly describes: boolean;
  private readonly entries: PasswordFileEntry[] = [];
  private pending: AdministrativeUser[] = [];

  constructor(args: readonly string[], private readonly host: OrapwdHost) {
    this.describes = args[0]?.toLowerCase() === 'describe';
    this.values = parseKeywords(this.describes ? args.slice(1) : args);
  }

  start(): OrapwdReply {
    if (this.values === null) return usage();
    if (this.describes) return this.describe();
    if (this.affirmative('delete')) return failure(OPW_ERRORS.OPW_00023);
    const path = this.value('file');
    if (path === undefined || this.format() === null) return usage();
    if (path.startsWith('+')) return failure(OPW_ERRORS.OPW_00009);
    if (this.host.exists(path) && !this.affirmative('force')) return failure(OPW_ERRORS.OPW_00005);
    const refusal = this.collectEntries();
    return refusal ?? this.proceed([]);
  }

  answer(password: string): OrapwdReply {
    const username = this.pending.shift();
    if (username === undefined || password === '') return usage();
    const refused = this.admit(username, password);
    return refused ?? this.proceed([]);
  }

  private describe(): OrapwdReply {
    const path = this.value('file');
    if (path === undefined || this.values!.size > 1) return usage();
    const content = this.host.exists(path) ? this.host.read(path) : null;
    if (content === null) return failure(OPW_ERRORS.OPW_00001);
    const file = PasswordFile.parse(content);
    if (file === null) return failure(OPW_ERRORS.OPW_00003);
    return { lines: [`Password file Description : format=${file.format} `], prompt: null, exitCode: EXIT_SUCCESS };
  }

  private collectEntries(): OrapwdReply | null {
    const migrates = this.value('input_file') !== undefined;
    const users: readonly AdministrativeUser[] = migrates ? ['SYS'] : ['SYS', 'SYSBACKUP', 'SYSDG', 'SYSKM'];
    for (const username of users) {
      const requested = this.value(username.toLowerCase());
      const byDirectory = DIRECTORY_AUTHENTICATED.exec(requested ?? '');
      if (byDirectory !== null) {
        if (this.format() !== '12.2') return failure(OPW_ERRORS.OPW_00031);
        const authentication = byDirectory[1].toLowerCase() === 'global' ? 'GLOBAL' : 'EXTERNAL';
        this.entries.push({ ...passwordEntry(username, PRIVILEGES_OF[username], null), authentication, externalName: byDirectory[2] });
        continue;
      }
      const wanted = requested === undefined ? username === 'SYS' && !migrates : /^(y|yes|password)$/i.test(requested);
      if (!wanted) continue;
      const given = username === 'SYS' ? this.values!.get('password') : undefined;
      if (given === undefined) {
        this.pending.push(username);
        continue;
      }
      const refused = this.admit(username, given);
      if (refused !== null) return refused;
    }
    return null;
  }

  private admit(username: AdministrativeUser, password: string): OrapwdReply | null {
    const problem = complexityProblem(username, password);
    if (problem !== null) return failure(oracleError(OPW_ERRORS.OPW_00029, username, problem));
    this.entries.push(passwordEntry(username, PRIVILEGES_OF[username], passwordVerifier(username, password)));
    return null;
  }

  private proceed(lines: string[]): OrapwdReply {
    if (this.pending.length > 0) return { lines: [...lines, ''], prompt: { kind: 'password', promptText: `Enter password for ${this.pending[0]}: ` }, exitCode: EXIT_USAGE };
    const file = this.composed();
    if (!(file instanceof PasswordFile)) return file;
    if (!this.host.write(this.value('file')!, file.render())) return failure(OPW_ERRORS.OPW_00001);
    return { lines, prompt: null, exitCode: EXIT_SUCCESS };
  }

  private composed(): PasswordFile | OrapwdReply {
    const format = this.format()!;
    const source = this.value('input_file');
    if (source === undefined) return PasswordFile.create(format, this.entries);
    const content = this.host.exists(source) ? this.host.read(source) : null;
    if (content === null) return failure(OPW_ERRORS.OPW_00001);
    const migrated = PasswordFile.parse(content);
    return migrated === null ? failure(oracleError(OPW_ERRORS.OPW_00025, source)) : migrated.migratedTo(format, this.entries);
  }

  private value(keyword: string): string | undefined {
    return this.values!.get(keyword) || undefined;
  }

  private affirmative(keyword: string): boolean {
    return /^y(es)?$/i.test(this.value(keyword) ?? '');
  }

  private format(): PasswordFileFormat | null {
    const format = this.value('format') ?? '12.2';
    return format === '12' || format === '12.2' ? format : null;
  }
}

export function runOrapwd(args: readonly string[], host: OrapwdHost, stdin = ''): { output: string; exitCode: number } {
  const program = new Orapwd(args, host);
  const lines: string[] = [];
  let buffered = stdin.split('\n', 1)[0];
  let reply = program.start();
  while (reply.prompt !== null) {
    lines.push(...reply.lines, reply.prompt.promptText);
    reply = program.answer(buffered);
    buffered = '';
  }
  lines.push(...reply.lines);
  return { output: lines.map(line => `${line}\n`).join(''), exitCode: reply.exitCode };
}
