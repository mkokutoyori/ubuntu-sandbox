import type { ArgumentSpec, EnumValue } from '../../ArgumentTypes';
import type { CommandSpec, CommandStep } from '../../CommandTable';
import { number } from './asaCommandSpec';
import { ASA_ALL_MODES, ASA_ENABLED_MODES } from './asaModes';

export interface AsaAdministrationHost {
  username(text: string, present: boolean): string;
  passwordMinimum(key: typeof PASSWORD_MINIMUMS[number][0], value: number | undefined): string;
  passwordLifetime(days: number): string;
  passwordReuse(interval: number | undefined): string;
  passwordUsernameCheck(on: boolean): string;
  passwordAuthenticate(on: boolean): string;
  changePasswordTyped(text: string): string;
  passwordHistory(hashes: string): string;
  enablePassword(text: string): string;
  loginPassword(text: string | undefined): string;
  authentication(service: string, method: string, present: boolean): string;
  commandAuthorization(text: string | undefined): string;
  serviceType(type: string | undefined): string;
  execAuthorization(text: string | undefined): string;
  maxFailedLogins(count: string | undefined): string;
  privilege(text: string, present: boolean): string;
  showLocalUsers(lockedOnly: boolean): string;
  clearLocalUsers(what: 'lockout' | 'fail-attempts', text: string): string;
  showCurrentPrivilege(): string;
  nameAddress(text: string, present: boolean): string;
  showNamed(on: boolean): string;
}

const PASSWORD_MINIMUMS = [
  ['length', 'Minimum length of a password', 3], ['changes', 'Characters to change between the old and the new password', 0], ['lowercase', 'Minimum number of lower case characters', 0],
  ['uppercase', 'Minimum number of upper case characters', 0], ['numeric', 'Minimum number of digits', 0], ['special', 'Minimum number of special characters', 0],
] as const;

type Args = Readonly<Record<string, string | undefined>>;

const rest = (name: string, description: string, alternatives: readonly EnumValue[] = [], optional = false): ArgumentSpec => ({
  name, type: 'REST', description, ...(alternatives.length > 0 ? { alternatives, leadingOnly: true } : {}), ...(optional ? { optional: true } : {}),
});

const word = (name: string, description: string): ArgumentSpec => ({ name, type: 'WORD', description });

const choice = (name: string, description: string, values: readonly EnumValue[]): ArgumentSpec => ({ name, type: 'ENUM', description, values });

const CONSOLES: readonly EnumValue[] = [
  { keyword: 'enable', description: 'Authenticate users who access privileged EXEC mode with the enable command' },
  { keyword: 'http', description: 'Authenticate ASDM users who access the ASA over HTTPS' },
  { keyword: 'serial', description: 'Authenticate users who access the ASA using the serial console port' },
  { keyword: 'ssh', description: 'Authenticate users who access the ASA using SSH' },
  { keyword: 'telnet', description: 'Authenticate users who access the ASA using Telnet' },
];

const PRIVILEGE_FORMS: readonly EnumValue[] = [
  { keyword: 'clear', description: 'Set the privilege for the clear form of the command' },
  { keyword: 'cmd', description: 'Set the privilege for the configure form of the command' },
  { keyword: 'configure', description: 'Set the privilege for the configure form of the command' },
  { keyword: 'level', description: 'Set the privilege for every form of the command' },
  { keyword: 'show', description: 'Set the privilege for the show form of the command' },
];

const EXEC_SOURCES: readonly EnumValue[] = [
  { keyword: 'LOCAL', description: 'Retrieve authorization attributes from the local user database' },
  { keyword: 'authentication-server', description: 'Retrieve authorization attributes from the server that authenticated the user' },
];

const LOCAL_METHOD: readonly EnumValue[] = [{ keyword: 'LOCAL', description: 'The local user database' }];

const SERVICE_TYPES: readonly EnumValue[] = [
  { keyword: 'admin', description: 'Allow the CLI and privileged EXEC mode' },
  { keyword: 'nas-prompt', description: 'Allow the CLI without the enable command' },
  { keyword: 'remote-access', description: 'Refuse management access' },
];

export function asaAdministrationFamily(host: () => AsaAdministrationHost): CommandSpec[] {
  const spec = (
    id: string, path: readonly CommandStep[], description: string, modes: readonly string[],
    run: (args: Args) => string, undo?: (args: Args) => string, undoOmitsArguments = false,
  ): CommandSpec => ({
    id, path, description, modes, minPrivilege: 0,
    run: (_session: unknown, args: Args) => run(args),
    ...(undo ? { undo: (_session: unknown, args: Args) => undo(args), undoOmitsArguments } : {}),
  } as unknown as CommandSpec);

  return [
    spec('username', ['username', rest('account', 'Name of the user, then password, nopassword or privilege')], 'Configure user authentication local database', ['config'],
      (args) => host().username(args.account ?? '', true), (args) => host().username(args.account ?? '', false)),
    ...PASSWORD_MINIMUMS.map(([key, description, least]) => spec(`password-policy-${key}`, ['password-policy', `minimum-${key}`, number('value', description, [least, 64])], description, ['config'],
      ({ value }) => host().passwordMinimum(key, Number(value)), () => host().passwordMinimum(key, undefined), true)),
    spec('password-policy-lifetime', ['password-policy', 'lifetime', number('days', 'Days before a password expires, 0 for never', [0, 65535])], 'Lifetime of the passwords', ['config'],
      ({ days }) => host().passwordLifetime(Number(days)), () => host().passwordLifetime(0), true),
    spec('password-policy-reuse', ['password-policy', 'reuse-interval', number('count', 'Previous passwords that cannot be used', [2, 7])], 'Prohibit the reuse of a password', ['config'],
      ({ count }) => host().passwordReuse(Number(count)), () => host().passwordReuse(undefined), true),
    spec('password-policy-username', ['password-policy', 'username-check'], 'Prohibit a password that matches a username', ['config'], () => host().passwordUsernameCheck(true), () => host().passwordUsernameCheck(false)),
    spec('password-policy-authenticate', ['password-policy', 'authenticate', 'enable'], 'Only change-password changes the password of the user', ['config'],
      () => host().passwordAuthenticate(true), () => host().passwordAuthenticate(false)),
    spec('change-password', ['change-password', rest('passwords', 'old-password, then new-password')], 'Change your own password', ASA_ENABLED_MODES, ({ passwords }) => host().changePasswordTyped(passwords ?? '')),
    spec('password-history', ['password-history', rest('hashes', 'Previous passwords, hashed')], 'Previous passwords of the user', ['config-username'], ({ hashes }) => host().passwordHistory(hashes ?? '')),
    spec('enable-password', ['enable', 'password', rest('password', 'Up to 127 character password')], 'Configure password for the enable command', ['config'],
      (args) => host().enablePassword(args.password ?? '')),
    ...(['passwd', 'password'] as const).map((keyword) => spec(keyword, [keyword, rest('password', 'Up to 80 character password')], 'Change Telnet console access password', ['config'],
      (args) => host().loginPassword(args.password), () => host().loginPassword(undefined), true)),
    spec('aaa-authentication', ['aaa', 'authentication', choice('service', 'Access to authenticate', CONSOLES), 'console', rest('method', 'Name of the AAA server group, or LOCAL', LOCAL_METHOD)],
      'Configure user authentication', ['config'],
      (args) => host().authentication(args.service ?? '', args.method ?? '', true), (args) => host().authentication(args.service ?? '', args.method ?? '', false)),
    spec('aaa-authorization-command', ['aaa', 'authorization', 'command', rest('method', 'Name of the TACACS+ server group, or LOCAL', LOCAL_METHOD)],
      'Authorize the commands entered at the CLI', ['config'], (args) => host().commandAuthorization(args.method ?? ''), () => host().commandAuthorization(undefined), true),
    spec('username-service-type', ['service-type', choice('type', 'Access allowed to the user', SERVICE_TYPES)], 'Restrict the access of the user', ['config-username'],
      (args) => host().serviceType(args.type), () => host().serviceType(undefined), true),
    spec('aaa-authorization-exec', ['aaa', 'authorization', 'exec', rest('source', 'Where the authorization attributes come from', EXEC_SOURCES)],
      'Perform administrative authorization for console connections', ['config'],
      (args) => host().execAuthorization(args.source), () => host().execAuthorization(undefined), true),
    spec('aaa-local-attempts', ['aaa', 'local', 'authentication', 'attempts', 'max-fail', word('count', '<1-16>  Maximum number of failed attempts')],
      'Limit the consecutive failed local login attempts', ['config'],
      (args) => host().maxFailedLogins(args.count), () => host().maxFailedLogins(undefined), true),
    spec('privilege', ['privilege', rest('assignment', 'Form, level, mode and command', PRIVILEGE_FORMS)], 'Configure privilege levels for commands', ['config'],
      (args) => host().privilege(args.assignment ?? '', true), (args) => host().privilege(args.assignment ?? '', false)),
    spec('show-aaa-local-user', ['show', 'aaa', 'local', 'user', { ...choice('locked', 'Only the locked users', [{ keyword: 'locked', description: 'Show the users that are currently locked' }]), optional: true }],
      'Show the failed attempts and the lockout status of the local users', ASA_ENABLED_MODES, (args) => host().showLocalUsers(args.locked !== undefined)),
    ...(['lockout', 'fail-attempts'] as const).map((what) => spec(`clear-aaa-local-user-${what}`, ['clear', 'aaa', 'local', 'user', what, rest('user', 'username NAME, or all')],
      what === 'lockout' ? 'Clear the lockout status of users' : 'Reset the number of failed attempts', ASA_ENABLED_MODES, (args) => host().clearLocalUsers(what, args.user ?? ''))),
    spec('show-curpriv', ['show', 'curpriv'], 'Display current privilege level', ASA_ALL_MODES, () => host().showCurrentPrivilege()),
    spec('names', ['names'], 'Enable name to IP address mapping', ['config'], () => host().showNamed(true), () => host().showNamed(false)),
    spec('name', ['name', rest('entry', 'IP address, then the name')], 'Associate a name with an IP address', ['config'],
      (args) => host().nameAddress(args.entry ?? '', true), (args) => host().nameAddress(args.entry ?? '', false)),
  ];
}
