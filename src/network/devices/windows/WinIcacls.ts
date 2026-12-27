import type { WindowsFileSystem, AceInheritFlag, WinACE, WinSecurityDescriptor } from './WindowsFileSystem';
import type { WindowsUserManager } from './WindowsUserManager';
import { WIN32_MESSAGES } from './Win32Messages';
import { mayChangePermissions, mayReadPermissions, permits, type FsPrincipal } from './WindowsFsAccess';
import { fileRightsMask, RIGHT_NAMES } from './FileRights';
import { hasWildcard, joinPath, nameMatcher, splitFileSpec } from './WinPathSpec';

export interface IcaclsContext {
  fs: WindowsFileSystem;
  cwd: string;
  userManager: WindowsUserManager;
  principal: FsPrincipal;
  mayAssignOwner(path: string, owner: string): 'yes' | 'access-denied' | 'not-assignable';
  descriptorChanged?(path: string, previous: WinSecurityDescriptor): void;
}

const USAGE = 'ERROR: No file name specified.\nUsage: ICACLS name [/grant[:r] user:perm] [/deny user:perm]\n              [/remove user] [/T] [/C] [/L] [/Q]';
const summary = (processed: number, failures: number): string => `Successfully processed ${processed} files; Failed processing ${failures} files`;
const INHERIT_ORDER: readonly AceInheritFlag[] = ['OI', 'CI', 'IO', 'NP'];
const SIMPLE_RIGHTS: Readonly<Record<string, readonly string[]>> = {
  F: ['FullControl'],
  M: ['Modify', 'Read', 'Write', 'Execute', 'Delete'],
  RX: ['ReadAndExecute', 'Read', 'Execute'],
  R: ['Read'],
  W: ['Write'],
  D: ['Delete'],
  N: ['None'],
};

type Operation =
  | { kind: 'grant'; replace: boolean; specs: string[] }
  | { kind: 'deny'; specs: string[] }
  | { kind: 'remove'; only: 'allow' | 'deny' | null; principals: string[] }
  | { kind: 'inheritance'; mode: 'e' | 'd' | 'r' }
  | { kind: 'owner'; account: string }
  | { kind: 'reset' };

interface ParsedSpec {
  readonly principal: string;
  readonly inherit: AceInheritFlag[];
  readonly permissions: string[];
}

interface Request {
  readonly operations: Operation[];
  readonly quiet: boolean;
  readonly recurse: boolean;
  readonly persist: boolean;
}

interface Target {
  readonly path: string;
  readonly shown: string;
  readonly unreadable?: boolean;
}

function takeValues(args: readonly string[], from: number): string[] {
  const values: string[] = [];
  for (let i = from; i < args.length && !args[i].startsWith('/'); i++) values.push(args[i]);
  return values;
}

function parseOperations(args: readonly string[]): Request | string {
  const operations: Operation[] = [];
  let quiet = false;
  let recurse = false;
  let persist = false;
  for (let i = 1; i < args.length;) {
    const flag = args[i].toLowerCase();
    if (flag === '/grant' || flag === '/grant:r' || flag === '/deny' || flag.startsWith('/remove')) {
      const values = takeValues(args, i + 1);
      if (values.length === 0) return `Invalid parameter "${args[i]}"`;
      if (flag === '/deny') operations.push({ kind: 'deny', specs: values });
      else if (flag.startsWith('/grant')) operations.push({ kind: 'grant', replace: flag === '/grant:r', specs: values });
      else {
        const suffix = flag.slice('/remove'.length);
        if (suffix !== '' && suffix !== ':g' && suffix !== ':d') return `Invalid parameter "${args[i]}"`;
        operations.push({ kind: 'remove', only: suffix === ':g' ? 'allow' : suffix === ':d' ? 'deny' : null, principals: values });
      }
      i += 1 + values.length;
      continue;
    }
    if (flag.startsWith('/inheritance:')) {
      const mode = flag.slice('/inheritance:'.length);
      if (mode !== 'e' && mode !== 'd' && mode !== 'r') return `Invalid parameter "${args[i]}"`;
      operations.push({ kind: 'inheritance', mode });
      i++;
      continue;
    }
    if (flag === '/setowner') {
      const account = args[i + 1];
      if (account === undefined || account.startsWith('/')) return `Invalid parameter "${args[i]}"`;
      operations.push({ kind: 'owner', account });
      i += 2;
      continue;
    }
    if (flag === '/reset') operations.push({ kind: 'reset' });
    else if (flag === '/q') quiet = true;
    else if (flag === '/t') recurse = true;
    else if (flag === '/c') persist = true;
    else if (flag !== '/l') return `Invalid parameter "${args[i]}"`;
    i++;
  }
  return { operations, quiet, recurse, persist };
}

function parseRights(text: string): string[] | null {
  const listed = /^\((.*)\)$/.exec(text);
  const tokens = listed === null ? text.match(/RX|[FMRWDN]/g) ?? [] : listed[1].split(',').map((token) => token.trim());
  if (tokens.length === 0 || (listed === null && tokens.join('') !== text)) return null;
  const rights = new Set<string>();
  for (const token of tokens) {
    const named = SIMPLE_RIGHTS[token] ?? (listed !== null && token in RIGHT_NAMES ? [RIGHT_NAMES[token]] : null);
    if (named === null) return null;
    named.forEach((right) => rights.add(right));
  }
  return [...rights];
}

function parseSpec(spec: string): ParsedSpec | null {
  const colon = spec.lastIndexOf(':');
  if (colon <= 0) return null;
  const principal = spec.slice(0, colon).replace(/^"|"$/g, '');
  let rest = spec.slice(colon + 1).toUpperCase();
  const inherit: AceInheritFlag[] = [];
  for (;;) {
    const flag = INHERIT_ORDER.find((candidate) => rest.startsWith(`(${candidate})`));
    if (flag === undefined) break;
    if (!inherit.includes(flag)) inherit.push(flag);
    rest = rest.slice(flag.length + 2);
  }
  const permissions = parseRights(rest);
  if (permissions === null) return null;
  return { principal, inherit: INHERIT_ORDER.filter((flag) => inherit.includes(flag)), permissions };
}

const SHOWN_SIMPLE = ['F', 'M', 'RX', 'R', 'W', 'D'] as const;

export function rightsToken(permissions: readonly string[]): string {
  const held = fileRightsMask(permissions);
  if (held === 0) return 'N';
  let left = held;
  const tokens: string[] = [];
  const take = (token: string, mask: number): void => {
    if ((held & mask) !== mask || (left & mask) === 0) return;
    tokens.push(token);
    left &= ~mask;
  };
  for (const token of SHOWN_SIMPLE) take(token, fileRightsMask(SIMPLE_RIGHTS[token]));
  for (const [token, right] of Object.entries(RIGHT_NAMES)) take(token, fileRightsMask([right]));
  return tokens.join(',');
}

export function icaclsAceText(ace: WinACE, displayName: string): string {
  const flags = [...(ace.inherited ? ['I'] : []), ...INHERIT_ORDER.filter((flag) => (ace.inherit ?? []).includes(flag))];
  const deny = ace.type === 'deny' ? '(DENY)' : '';
  return `${displayName}:${flags.map((flag) => `(${flag})`).join('')}${deny}(${rightsToken(ace.permissions)})`;
}

function aclLines(ctx: IcaclsContext, { path, shown }: Target): string {
  const entries = ctx.fs.aclOf(path).map((ace) => icaclsAceText(ace, ctx.userManager.qualifiedAccountName(ace.principal) ?? ace.principal));
  const indent = ' '.repeat(shown.length + 1);
  const lines = entries.map((text, index) => (index === 0 ? `${shown} ${text}` : `${indent}${text}`));
  return [...(lines.length > 0 ? lines : [shown]), ''].join('\n');
}

function applyAnnounced(ctx: IcaclsContext, absPath: string, operation: Operation): string | null {
  const previous = ctx.fs.effectiveDescriptorOf(absPath);
  const failure = apply(ctx, absPath, operation);
  if (previous !== null) ctx.descriptorChanged?.(absPath, previous);
  return failure;
}

function accountNamed(ctx: IcaclsContext, account: string): string | null {
  const name = account.startsWith('*') ? ctx.userManager.principalNameOf(account.slice(1)) : account;
  return name === undefined ? null : ctx.userManager.accessEntryName(name);
}

function assignOwner(ctx: IcaclsContext, absPath: string, account: string): string | null {
  const owner = accountNamed(ctx, account);
  if (owner === null) return `${account}: ${WIN32_MESSAGES.get(1332)}`;
  const qualified = ctx.userManager.qualifiedAccountName(owner) ?? owner;
  const outcome = ctx.mayAssignOwner(absPath, qualified);
  if (outcome !== 'yes') return `${absPath}: ${WIN32_MESSAGES.get(outcome === 'access-denied' ? 5 : 1307)}`;
  ctx.fs.setOwner(absPath, qualified);
  return null;
}

function apply(ctx: IcaclsContext, absPath: string, operation: Operation): string | null {
  const entry = ctx.fs.resolve(absPath);
  if (entry === null) return null;
  if (operation.kind === 'inheritance') {
    ctx.fs.setAclProtection(absPath, operation.mode !== 'e', operation.mode === 'd');
    return null;
  }
  if (operation.kind === 'reset') {
    ctx.fs.setAclProtection(absPath, false);
    entry.acl = [];
    return null;
  }
  if (operation.kind === 'owner') return assignOwner(ctx, absPath, operation.account);
  if (operation.kind === 'remove') {
    for (const principal of operation.principals) {
      const name = accountNamed(ctx, principal);
      if (name === null) return `${principal}: ${WIN32_MESSAGES.get(1332)}`;
      entry.acl = entry.acl.filter((ace) => !(ctx.fs.sameAccount(ace.principal, name) && (operation.only === null || ace.type === operation.only)));
    }
    return null;
  }
  for (const spec of operation.specs) {
    const parsed = parseSpec(spec);
    if (parsed === null) return `Invalid parameter "${spec}"`;
    const name = accountNamed(ctx, parsed.principal);
    if (name === null) return `${parsed.principal}: ${WIN32_MESSAGES.get(1332)}`;
    const type = operation.kind === 'deny' ? 'deny' : 'allow';
    if (operation.kind === 'grant' && operation.replace) {
      entry.acl = entry.acl.filter((ace) => !(ctx.fs.sameAccount(ace.principal, name) && ace.type === 'allow'));
    }
    const previous = entry.acl.filter((ace) => ctx.fs.sameAccount(ace.principal, name) && ace.type === type && sameFlags(ace.inherit, parsed.inherit));
    const permissions = [...new Set([...previous.flatMap((ace) => ace.permissions), ...parsed.permissions])];
    entry.acl = entry.acl.filter((ace) => !previous.includes(ace));
    entry.acl.push({ principal: name, type, permissions, ...(parsed.inherit.length > 0 ? { inherit: parsed.inherit } : {}) });
  }
  return null;
}

function sameFlags(left: readonly AceInheritFlag[] | undefined, right: readonly AceInheritFlag[]): boolean {
  const a = left ?? [];
  return a.length === right.length && a.every((flag) => right.includes(flag));
}

const indexOrder = (left: string, right: string): number => (left.toUpperCase() < right.toUpperCase() ? -1 : 1);

function targetsOf(ctx: IcaclsContext, name: string, recurse: boolean): Target[] {
  const spec = splitFileSpec(ctx.fs, ctx.cwd, name);
  if (spec === null) return [];
  const typedDirectory = /^(.*[\\/])?[^\\/]*$/.exec(name)?.[1] ?? '';
  const matches = spec.pattern === null ? null : hasWildcard(name) ? nameMatcher(spec.pattern) : (entry: string) => entry.toLowerCase() === spec.pattern!.toLowerCase();
  const targets: Target[] = [];
  const visit = (directory: string, shownAt: (entry: string) => string): void => {
    for (const child of ctx.fs.listDirectory(directory).map((entry) => entry.name).sort(indexOrder)) {
      const path = joinPath(directory, child);
      const shown = shownAt(child);
      if (matches === null || matches(child)) targets.push({ path, shown: matches !== null && !hasWildcard(name) && directory === spec.directory ? name : shown });
      if (!recurse || !ctx.fs.isDirectory(path)) continue;
      if (permits(ctx.fs, path, ctx.principal, 'read')) visit(path, (entry) => joinPath(shown, entry));
      else targets.push({ path, shown, unreadable: true });
    }
  };
  if (matches === null) targets.push({ path: spec.directory, shown: name });
  if (matches !== null || recurse) visit(spec.directory, (entry) => (matches === null ? joinPath(name.replace(/[\\/]+$/, ''), entry) : `${typedDirectory}${entry}`));
  return targets;
}

function processOne(ctx: IcaclsContext, target: Target, operations: readonly Operation[]): string | null {
  const denied = `${target.shown}: ${WIN32_MESSAGES.get(5)}`;
  if (target.unreadable === true) return denied;
  if (operations.length === 0) return mayReadPermissions(ctx.fs, target.path, ctx.principal) ? null : denied;
  if (operations.some(({ kind }) => kind !== 'owner') && !mayChangePermissions(ctx.fs, target.path, ctx.principal)) return denied;
  for (const operation of operations) {
    const error = applyAnnounced(ctx, target.path, operation);
    if (error !== null) return error;
  }
  return null;
}

export function cmdIcacls(ctx: IcaclsContext, args: string[]): string {
  if (args.length === 0) return USAGE;
  const request = parseOperations(args);
  if (typeof request === 'string') return request;
  const targets = targetsOf(ctx, args[0], request.recurse);
  if (targets.length === 0) return `${args[0]}: ${WIN32_MESSAGES.get(2)}\n${summary(0, 1)}`;
  const lines: string[] = [];
  let processed = 0;
  let failures = 0;
  for (const target of targets) {
    const error = processOne(ctx, target, request.operations);
    if (error !== null) {
      lines.push(error);
      failures++;
      if (!request.persist) break;
      continue;
    }
    processed++;
    if (request.operations.length === 0) lines.push(aclLines(ctx, target));
    else if (!request.quiet) lines.push(`processed file: ${target.shown}`);
  }
  return [...lines, summary(processed, failures)].join('\n');
}
