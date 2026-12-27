import type { WindowsFileSystem, AceInheritFlag, WinACE, WinSecurityDescriptor } from './WindowsFileSystem';
import type { WindowsUserManager } from './WindowsUserManager';
import { WIN32_MESSAGES } from './Win32Messages';
import { mayChangePermissions, mayReadPermissions, type FsPrincipal } from './WindowsFsAccess';

export interface IcaclsContext {
  fs: WindowsFileSystem;
  cwd: string;
  userManager: WindowsUserManager;
  principal: FsPrincipal;
  descriptorChanged?(path: string, previous: WinSecurityDescriptor): void;
}

const USAGE = 'ERROR: No file name specified.\nUsage: ICACLS name [/grant[:r] user:perm] [/deny user:perm]\n              [/remove user] [/T] [/C] [/L] [/Q]';
const SUCCESS = 'Successfully processed 1 files; Failed processing 0 files';
const FAILURE = 'Successfully processed 0 files; Failed processing 1 files';
const INHERIT_ORDER: readonly AceInheritFlag[] = ['OI', 'CI', 'IO', 'NP'];
const SIMPLE_RIGHTS: Readonly<Record<string, readonly string[]>> = {
  F: ['FullControl'],
  M: ['Modify', 'Read', 'Write', 'Execute', 'Delete'],
  RX: ['ReadAndExecute', 'Read', 'Execute'],
  R: ['Read'],
  W: ['Write'],
  D: ['Delete'],
  N: ['None'],
  AD: ['AppendData'],
};

type Operation =
  | { kind: 'grant'; replace: boolean; specs: string[] }
  | { kind: 'deny'; specs: string[] }
  | { kind: 'remove'; only: 'allow' | 'deny' | null; principals: string[] }
  | { kind: 'inheritance'; mode: 'e' | 'd' | 'r' };

interface ParsedSpec {
  readonly principal: string;
  readonly inherit: AceInheritFlag[];
  readonly permissions: string[];
}

function failed(message: string): string {
  return `${message}\n${FAILURE}`;
}

function takeValues(args: readonly string[], from: number): string[] {
  const values: string[] = [];
  for (let i = from; i < args.length && !args[i].startsWith('/'); i++) values.push(args[i]);
  return values;
}

function parseOperations(args: readonly string[]): { operations: Operation[]; quiet: boolean } | string {
  const operations: Operation[] = [];
  let quiet = false;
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
    if (flag === '/q') quiet = true;
    else if (flag !== '/t' && flag !== '/c' && flag !== '/l') return `Invalid parameter "${args[i]}"`;
    i++;
  }
  return { operations, quiet };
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
  const token = rest.replace(/^\((.*)\)$/, '$1');
  const permissions = SIMPLE_RIGHTS[token];
  if (permissions === undefined) return null;
  return { principal, inherit: INHERIT_ORDER.filter((flag) => inherit.includes(flag)), permissions: [...permissions] };
}

export function rightsToken(permissions: readonly string[]): string {
  const has = (name: string): boolean => permissions.some((permission) => permission.toLowerCase() === name.toLowerCase());
  if (has('FullControl')) return 'F';
  if (has('Modify')) return 'M';
  if (has('ReadAndExecute')) return 'RX';
  if (has('Read') && has('Write')) return 'R,W';
  if (has('Read')) return 'R';
  if (has('Write')) return 'W';
  if (has('Delete')) return 'D';
  if (has('AppendData')) return 'AD';
  if (has('None')) return 'N';
  return permissions.join(',');
}

export function icaclsAceText(ace: WinACE, displayName: string): string {
  const flags = [...(ace.inherited ? ['I'] : []), ...INHERIT_ORDER.filter((flag) => (ace.inherit ?? []).includes(flag))];
  const deny = ace.type === 'deny' ? '(DENY)' : '';
  return `${displayName}:${flags.map((flag) => `(${flag})`).join('')}${deny}(${rightsToken(ace.permissions)})`;
}

function formatAcl(ctx: IcaclsContext, absPath: string, displayPath: string): string {
  const entries = ctx.fs.aclOf(absPath).map((ace) => icaclsAceText(ace, ctx.userManager.qualifiedAccountName(ace.principal) ?? ace.principal));
  const indent = ' '.repeat(displayPath.length + 1);
  const lines = entries.map((text, index) => (index === 0 ? `${displayPath} ${text}` : `${indent}${text}`));
  return [...(lines.length > 0 ? lines : [displayPath]), '', SUCCESS].join('\n');
}

function applyAnnounced(ctx: IcaclsContext, absPath: string, operation: Operation): string | null {
  const previous = ctx.fs.effectiveDescriptorOf(absPath);
  const failure = apply(ctx, absPath, operation);
  if (previous !== null) ctx.descriptorChanged?.(absPath, previous);
  return failure;
}

function apply(ctx: IcaclsContext, absPath: string, operation: Operation): string | null {
  const entry = ctx.fs.resolve(absPath);
  if (entry === null) return null;
  if (operation.kind === 'inheritance') {
    ctx.fs.setAclProtection(absPath, operation.mode !== 'e', operation.mode === 'd');
    return null;
  }
  if (operation.kind === 'remove') {
    for (const principal of operation.principals) {
      const name = ctx.userManager.accessEntryName(principal);
      if (name === null) return `${principal}: ${WIN32_MESSAGES.get(1332)}`;
      entry.acl = entry.acl.filter((ace) => !(ctx.fs.sameAccount(ace.principal, name) && (operation.only === null || ace.type === operation.only)));
    }
    return null;
  }
  for (const spec of operation.specs) {
    const parsed = parseSpec(spec);
    if (parsed === null) return `Invalid parameter "${spec}"`;
    const name = ctx.userManager.accessEntryName(parsed.principal);
    if (name === null) return `${parsed.principal}: ${WIN32_MESSAGES.get(1332)}`;
    const type = operation.kind === 'deny' ? 'deny' : 'allow';
    if (operation.kind === 'grant' && operation.replace) {
      entry.acl = entry.acl.filter((ace) => !(ctx.fs.sameAccount(ace.principal, name) && ace.type === 'allow'));
    }
    entry.acl = entry.acl.filter((ace) => !(ctx.fs.sameAccount(ace.principal, name) && ace.type === type && sameFlags(ace.inherit, parsed.inherit)));
    entry.acl.push({ principal: name, type, permissions: parsed.permissions, ...(parsed.inherit.length > 0 ? { inherit: parsed.inherit } : {}) });
  }
  return null;
}

function sameFlags(left: readonly AceInheritFlag[] | undefined, right: readonly AceInheritFlag[]): boolean {
  const a = left ?? [];
  return a.length === right.length && a.every((flag) => right.includes(flag));
}

export function cmdIcacls(ctx: IcaclsContext, args: string[]): string {
  if (args.length === 0) return USAGE;
  const path = args[0];
  const absPath = ctx.fs.normalizePath(path, ctx.cwd);
  if (!ctx.fs.resolve(absPath)) return failed(`${path}: ${WIN32_MESSAGES.get(2)}`);
  const parsed = parseOperations(args);
  if (typeof parsed === 'string') return parsed;
  const denied = failed(`${path}: ${WIN32_MESSAGES.get(5)}`);
  if (parsed.operations.length === 0) return mayReadPermissions(ctx.fs, absPath, ctx.principal) ? formatAcl(ctx, absPath, path) : denied;
  if (!mayChangePermissions(ctx.fs, absPath, ctx.principal)) return denied;
  for (const operation of parsed.operations) {
    const error = applyAnnounced(ctx, absPath, operation);
    if (error !== null) return failed(error);
  }
  return parsed.quiet ? SUCCESS : `processed file: ${path}\n${SUCCESS}`;
}
