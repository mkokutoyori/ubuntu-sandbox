import type { WindowsFileSystem, WinSecurityDescriptor } from './WindowsFileSystem';
import type { CommandInput } from './WinFileCommands';
import { askLine } from './WinCommandInput';
import { extractRemoteTarget, invalidSyntax, type RemoteTarget } from './WinRemoteTarget';
import { joinPath, nameMatcher, splitFileSpec } from './WinPathSpec';
import { WIN32_MESSAGES } from './Win32Messages';
import { uncTargetOf } from './windowsPath';

export interface TakeownContext {
  readonly fs: WindowsFileSystem;
  readonly cwd: string;
  readonly account: string;
  readonly administrator: boolean;
  readonly ask: CommandInput;
  setExitCode(code: number): void;
  sharedDirectory(share: string): string | null;
  mayTakeOwnership(path: string): boolean;
  mayList(path: string): boolean;
  descriptorChanged(path: string, previous: WinSecurityDescriptor): void;
}

interface TakeownRequest {
  readonly file: string;
  readonly toAdministrators: boolean;
  readonly recurse: boolean;
  readonly answer: 'Y' | 'N' | null;
}

interface Walk {
  readonly ctx: TakeownContext;
  readonly request: TakeownRequest;
  readonly output: string[];
  failed: boolean;
}

const ADMINISTRATORS = 'BUILTIN\\Administrators';
const HELP = `
TAKEOWN [/S system [/U username [/P [password]]]]
        /F filename [/A] [/R [/D prompt]]

Description:
    This tool allows an administrator to recover access to a file that
    was denied by re-assigning file ownership.

Parameter List: 
    /S           system          Specifies the remote system to
                                 connect to.

    /U           [domain\\]user   Specifies the user context under
                                 which the command should execute.

    /P           [password]      Specifies the password for the
                                 given user context.
                                 Prompts for input if omitted.

    /F           filename        Specifies the filename or directory
                                 name pattern. Wildcard "*" can be used
                                 to specify the pattern. Allows
                                 sharename\\filename.

    /A                           Gives ownership to the administrators
                                 group instead of the current user.

    /R                           Recurse: instructs tool to operate on
                                 files in specified directory and all 
                                 subdirectories.

    /D           prompt          Default answer used when the current user
                                 does not have the "list folder" permission
                                 on a directory.  This occurs while operating
                                 recursively (/R) on sub-directories. Valid 
                                 values "Y" to take ownership or "N" to skip.

    /SKIPSL                      Do not follow symbolic links.
                                 Only applicable with /R.

    /?                           Displays this help message.

    NOTE: 1) If /A is not specified, file ownership will be given to the
             current logged on user.

          2) Mixed patterns using "?" and "*" are not supported.

          3) /D is used to suppress the confirmation prompt.

Examples: 
    TAKEOWN /?
    TAKEOWN /F lostfile
    TAKEOWN /F \\\\system\\share\\lostfile /A
    TAKEOWN /F directory /R /D N
    TAKEOWN /F directory /R /A
    TAKEOWN /F *
    TAKEOWN /F C:\\Windows\\System32\\acme.exe
    TAKEOWN /F %windir%\\*.txt
    TAKEOWN /S system /F MyShare\\Acme*.doc
    TAKEOWN /S system /U user /F MyShare\\MyBinary.dll
    TAKEOWN /S system /U domain\\user /P password /F share\\filename
    TAKEOWN /S system /U user /P password /F Doc\\Report.doc /A
    TAKEOWN /S system /U user /P password /F Myshare\\* 
    TAKEOWN /S system /U user /P password /F Home\\Logon /R
    TAKEOWN /S system /U user /P password /F Myshare\\directory /R /A`;

const isSharePath = (path: string): boolean => path.startsWith('\\\\');

export function remoteTakeown(args: readonly string[]): RemoteTarget | null {
  const at = args.findIndex((word) => word.toLowerCase() === '/f') + 1;
  const file = at === 0 ? undefined : args[at];
  const named = extractRemoteTarget(args);
  if (named !== null) {
    return { ...named, rest: named.rest.map((word) => (word === file && !isSharePath(word) ? `\\\\${named.host}\\${word}` : word)) };
  }
  const unc = file === undefined ? null : uncTargetOf(file);
  return unc === null ? null : { host: unc.server, rest: args };
}

function parse(args: readonly string[]): TakeownRequest | string {
  let file: string | undefined;
  let toAdministrators = false;
  let recurse = false;
  let skipLinks = false;
  let answer: 'Y' | 'N' | null = null;
  for (let index = 0; index < args.length; index++) {
    const flag = args[index].toLowerCase();
    if (flag === '/f') file = args[++index];
    else if (flag === '/a') toAdministrators = true;
    else if (flag === '/r') recurse = true;
    else if (flag === '/skipsl') skipLinks = true;
    else if (flag === '/d') {
      const value = args[++index]?.toUpperCase();
      if (value !== 'Y' && value !== 'N') return invalidSyntax('takeown');
      answer = value;
    } else return `ERROR: Invalid argument/option - '${args[index]}'.\nType "TAKEOWN /?" for usage.`;
  }
  if (file === undefined || file === '' || (!recurse && (answer !== null || skipLinks))) return invalidSyntax('takeown');
  return { file, toAdministrators, recurse, answer };
}

function localPath(ctx: TakeownContext, file: string): string {
  const unc = uncTargetOf(file);
  const directory = unc === null ? null : ctx.sharedDirectory(unc.share);
  return directory === null || unc === null ? ctx.fs.normalizePath(file, ctx.cwd) : joinPath(directory, unc.rest).replace(/\\+$/, '');
}

function targetsOf(ctx: TakeownContext, file: string): string[] {
  const spec = splitFileSpec(ctx.fs, ctx.cwd, localPath(ctx, file));
  if (spec === null) return [];
  if (spec.pattern === null) return [ctx.fs.canonicalPath(spec.directory)];
  const matches = nameMatcher(spec.pattern);
  return ctx.fs.listDirectory(spec.directory).filter(({ name }) => matches(name)).map(({ name }) => joinPath(spec.directory, name));
}

function recordChange(ctx: TakeownContext, path: string, change: () => void): void {
  const previous = ctx.fs.effectiveDescriptorOf(path);
  change();
  if (previous !== null) ctx.descriptorChanged(path, previous);
}

function take(walk: Walk, path: string): boolean {
  const { ctx, request, output } = walk;
  if (!ctx.mayTakeOwnership(path)) {
    output.push('', `ERROR: The current logged on user does not have ownership privileges on the file (or folder) "${path}".`);
    walk.failed = true;
    return false;
  }
  recordChange(ctx, path, () => ctx.fs.setOwner(path, request.toAdministrators ? ADMINISTRATORS : ctx.account));
  const owner = request.toAdministrators ? 'the administrators group' : `user "${ctx.account}"`;
  output.push('', `SUCCESS: The file (or folder): "${path}" now owned by ${owner}.`);
  return true;
}

async function replacementAnswer(walk: Walk, directory: string): Promise<string> {
  if (walk.request.answer !== null) return walk.request.answer;
  walk.output.push(
    '', `You do not have permissions to read the contents of directory "${directory}".`, '',
    'Do you want to replace the directory permissions with permissions granting you',
  );
  const answer = await askLine(walk.ctx, walk.output, 'full control ("Y" for YES, "N" for NO or "C" to CANCEL)? ');
  return (answer ?? 'C').trim().toUpperCase();
}

function grantFullControl(ctx: TakeownContext, directory: string): void {
  recordChange(ctx, directory, () => {
    const current = ctx.fs.securityDescriptorOf(directory);
    if (current === null) return;
    const acl = [{ principal: ctx.account, type: 'allow' as const, permissions: ['FullControl'], inherit: ['OI', 'CI'] as const }];
    ctx.fs.applySecurityDescriptor(directory, { ...current, acl, aclProtected: true });
  });
}

async function visit(walk: Walk, path: string): Promise<boolean> {
  const { ctx } = walk;
  if (!take(walk, path) || !walk.request.recurse || !ctx.fs.isDirectory(path)) return true;
  if (!ctx.mayList(path)) {
    const answer = await replacementAnswer(walk, path);
    if (answer === 'C') return false;
    if (answer !== 'Y') return true;
    grantFullControl(ctx, path);
  }
  for (const { name } of ctx.fs.listDirectory(path)) if (!(await visit(walk, joinPath(path, name)))) return false;
  return true;
}

export async function cmdTakeown(ctx: TakeownContext, args: readonly string[]): Promise<string> {
  const refuse = (message: string): string => {
    ctx.setExitCode(1);
    return message;
  };
  if (args.includes('/?')) return HELP;
  const request = parse(args);
  if (typeof request === 'string') return refuse(request);
  if (request.toAdministrators && !ctx.administrator) return refuse(`ERROR: ${WIN32_MESSAGES.get(1307)}`);
  const targets = targetsOf(ctx, request.file);
  if (targets.length === 0 || targets.some((path) => !ctx.fs.exists(path))) return refuse(`ERROR: ${WIN32_MESSAGES.get(2)}`);
  const walk: Walk = { ctx, request, output: [], failed: false };
  for (const path of targets) if (!(await visit(walk, path))) break;
  if (walk.failed) ctx.setExitCode(1);
  return walk.output.join('\n');
}
