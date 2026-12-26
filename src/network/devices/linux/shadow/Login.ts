import { getoptDiagnostic, shortOptions } from '../commands/Getopt';
import type { PamServiceSession } from '../pam/PamServiceSession';
import { PamFlag, PamReturn, pamStrError } from '../pam/PamReturnCode';
import type { SshKeygenTerminal } from '@/network/protocols/ssh/keygen/KeygenTypes';

const DEFAULT_RETRIES = 3;
const FORBIDDEN_PREFIXES = [
  '_RLD_=', 'BASH_ENV=', 'ENV=', 'HOME=', 'IFS=', 'KRB_CONF=', 'LD_', 'LIBPATH=', 'MAIL=', 'NLSPATH=', 'PATH=', 'SHELL=', 'SHLIB_PATH=',
];

export interface LoginRequest {
  readonly keepsEnvironment: boolean;
  readonly preauthenticated: boolean;
  readonly remoteHost: string | null;
  readonly user: string | null;
  readonly variables: readonly string[];
}

export type LoginLine = { readonly kind: 'request'; readonly request: LoginRequest } | { readonly kind: 'refusal'; readonly stderr: string };

export interface LoginHost {
  readonly hostName: string;
  readonly terminal: string;
  readonly origin: string | null;
  setting(name: string): string | null;
  hasAccount(name: string): boolean;
  begin(user: string | null, remoteHost: string | null): PamServiceSession;
  log(priority: 'info' | 'notice' | 'err', message: string): void;
  recordFailure(user: string, remoteHost: string): void;
}

export type LoginVerdict = { readonly user: string } | { readonly exitCode: number };

export function parseLogin(args: readonly string[], asRoot: boolean): LoginLine {
  const refuse = (stderr: string): LoginLine => ({ kind: 'refusal', stderr });
  if (!asRoot) return refuse('login: Cannot possibly work without effective root\n');
  const usage = 'Usage: login [-p] [name]\n       login [-p] [-h host] [-f name]\n';
  const checked = args.includes('--') ? args.slice(0, args.indexOf('--')) : args;
  if (checked.some((word) => word.startsWith('-') && word.length > 2)) return refuse(usage);
  let keepsEnvironment = false;
  let preauthenticated = false;
  let remoteHost: string | null = null;
  const operands: string[] = [];
  for (const option of shortOptions(args, 'd:fh:pr:')) {
    if (option.kind === 'operand') operands.push(option.value);
    else if (option.kind !== 'option') return refuse(`${getoptDiagnostic('login', option)}\n${usage}`);
    else if (option.letter === 'f') preauthenticated = true;
    else if (option.letter === 'p') keepsEnvironment = true;
    else if (option.letter === 'h') remoteHost = option.argument ?? '';
    else if (option.letter === 'r') return refuse(usage);
  }
  const [user = null, ...variables] = operands;
  if (preauthenticated && user === null) return refuse(usage);
  return { kind: 'request', request: { keepsEnvironment, preauthenticated, remoteHost, user, variables } };
}

export function loginWords({ keepsEnvironment, remoteHost, variables }: LoginRequest, user: string): string[] {
  return ['login', ...(keepsEnvironment ? ['-p'] : []), ...(remoteHost === null ? [] : ['-h', remoteHost]), '-f', '--', user, ...variables];
}

export function loginVariables(variables: readonly string[]): { readonly assignments: string[]; readonly refused: string[] } {
  const assignments: string[] = [];
  const refused: string[] = [];
  let unnamed = 0;
  for (const word of variables) {
    if (!word.includes('=')) assignments.push(`L${++unnamed}=${word}`);
    else if (FORBIDDEN_PREFIXES.some((prefix) => word.startsWith(prefix))) refused.push(`You may not change $${word.slice(0, word.indexOf('='))}`);
    else assignments.push(word);
  }
  return { assignments, refused };
}

export function placeOf(host: LoginHost, request: LoginRequest): string {
  const from = request.remoteHost ?? host.origin ?? '';
  return ` on '${host.terminal}'${from === '' ? '' : ` from '${from}'`}`;
}

export function reportPamFailure(host: LoginHost, code: number): string {
  host.log('err', pamStrError(code));
  return `\n${pamStrError(code)}`;
}

async function renewExpiredPassword(session: PamServiceSession, terminal: SshKeygenTerminal): Promise<number> {
  const dialogue = session.changeAuthtok(PamFlag.CHANGE_EXPIRED_AUTHTOK);
  const show = (): void => { for (const notice of dialogue.takeNotices()) terminal.print(notice); };
  show();
  while (!dialogue.finished) {
    dialogue.answer(await terminal.ask(dialogue.prompt, true));
    show();
  }
  return dialogue.code;
}

export async function authenticateLogin(host: LoginHost, request: LoginRequest, terminal: SshKeygenTerminal): Promise<LoginVerdict> {
  const session = host.begin(request.user === '' ? null : request.user, request.remoteHost);
  const { handle } = session.transaction;
  handle.userPrompt = `${host.hostName} login: `;
  const place = placeOf(host, request);
  const retries = Number(host.setting('LOGIN_RETRIES') ?? DEFAULT_RETRIES);
  const recorded = (): string => {
    const name = handle.user ?? '';
    const shown = name !== '' && (host.setting('LOG_UNKFAIL_ENAB')?.toLowerCase() === 'yes' || host.hasAccount(name));
    return shown ? name : 'UNKNOWN';
  };
  const giveUp = (failures: number): LoginVerdict => {
    host.log('notice', `TOO MANY LOGIN TRIES (${failures})${place} FOR '${recorded()}'`);
    terminal.print(`Maximum number of tries exceeded (${failures})`);
    session.end();
    return { exitCode: 0 };
  };
  const inform = (text: string): Promise<void> => {
    terminal.print(text.replace(/\n$/, ''));
    return Promise.resolve();
  };
  for (let failures = 1; !request.preauthenticated; failures += 1) {
    const code = await session.converse((prompt, echo) => terminal.ask(prompt, !echo), inform, true);
    if (code === PamReturn.SUCCESS) break;
    if (code === PamReturn.MAXTRIES) return giveUp(failures);
    host.log('notice', `FAILED LOGIN (${failures})${place} FOR '${recorded()}', ${pamStrError(code)}`);
    terminal.print('\nLogin incorrect');
    if (host.setting('FTMP_FILE') !== null) host.recordFailure(recorded(), request.remoteHost ?? '');
    if (failures >= retries) return giveUp(failures);
    handle.user = null;
  }
  for (const message of session.takeLoginMessages()) await inform(message);
  let settled = session.account();
  for (const message of session.takeLoginMessages()) await inform(message);
  if (settled === PamReturn.NEW_AUTHTOK_REQD) settled = await renewExpiredPassword(session, terminal);
  const user = handle.user ?? '';
  session.end();
  if (settled !== PamReturn.SUCCESS) {
    terminal.print(reportPamFailure(host, settled));
    return { exitCode: 1 };
  }
  return { user };
}
