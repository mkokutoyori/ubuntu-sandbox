import { isCanonical, type WindowsFileSystem, type AceInheritFlag, type WinACE, type WinSecurityDescriptor } from './WindowsFileSystem';
import type { WindowsUserManager } from './WindowsUserManager';
import { WIN32_MESSAGES } from './Win32Messages';
import { accessIdentities, guardedFileSystem, mayChangePermissions, mayReadPermissions, permits, type FsPrincipal } from './WindowsFsAccess';
import { fileDaclFrom, fileSddl, type SidLookup } from './FileSddl';
import { dominates, labelIdentity, type IntegrityLevel } from './security/MandatoryLabel';
import { parentPathOf } from './windowsPath';
import { fileRightsMask, RIGHT_NAMES } from './FileRights';
import { hasWildcard, joinPath, nameMatcher, splitFileSpec } from './WinPathSpec';

export interface IcaclsContext {
  fs: WindowsFileSystem;
  cwd: string;
  userManager: WindowsUserManager;
  principal: FsPrincipal;
  sids: SidLookup;
  mayRelabelAbove: boolean;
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
  | { kind: 'label'; level: IntegrityLevel; inherit: AceInheritFlag[] }
  | { kind: 'reset' };

type Inquiry =
  | { kind: 'findsid'; account: string }
  | { kind: 'verify' }
  | { kind: 'save'; file: string };

interface Substitution {
  readonly from: string;
  readonly to: string;
}

interface ParsedSpec {
  readonly principal: string;
  readonly inherit: AceInheritFlag[];
  readonly permissions: string[];
}

interface Request {
  readonly operations: Operation[];
  readonly inquiries: readonly Inquiry[];
  readonly restore: string | null;
  readonly substitutions: readonly Substitution[];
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

const INTEGRITY_LEVELS: Readonly<Record<string, IntegrityLevel>> = { l: 'low', low: 'low', m: 'medium', medium: 'medium', h: 'high', high: 'high' };
const NO_WRITE_UP = 'NW';

function parseLabel(text: string): Operation | null {
  const [, flags, level, policy] = /^((?:\([A-Z]{2}\))*)([A-Z]+)(?::\(?([A-Z]{2})\)?)?$/i.exec(text) ?? [];
  const known = INTEGRITY_LEVELS[(level ?? '').toLowerCase()];
  const asked: readonly string[] = (flags ?? '').toUpperCase().match(/[A-Z]{2}/g) ?? [];
  if (known === undefined || (policy !== undefined && policy.toUpperCase() !== NO_WRITE_UP)) return null;
  const inherit = INHERIT_ORDER.filter((flag) => asked.includes(flag));
  return inherit.length === new Set(asked).size ? { kind: 'label', level: known, inherit } : null;
}

function substitutionsOf(values: readonly string[]): Substitution[] | null {
  if (values.length === 0 || values.length % 2 !== 0) return null;
  return values.flatMap((from, index) => (index % 2 === 0 ? [{ from, to: values[index + 1] }] : []));
}

function inquiryOf(flag: string, value: string): Inquiry {
  return flag === '/save' ? { kind: 'save', file: value } : { kind: 'findsid', account: value };
}

function parseOperations(args: readonly string[]): Request | string {
  const operations: Operation[] = [];
  const inquiries: Inquiry[] = [];
  const substitutions: Substitution[] = [];
  let restore: string | null = null;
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
    if (flag === '/save' || flag === '/findsid' || flag === '/restore' || flag === '/setintegritylevel') {
      const value = args[i + 1];
      const label = flag === '/setintegritylevel' && value !== undefined ? parseLabel(value) : null;
      if (value === undefined || value.startsWith('/') || (flag === '/setintegritylevel' && label === null)) return `Invalid parameter "${value ?? args[i]}"`;
      if (label !== null) operations.push(label);
      else if (flag === '/restore') restore = value;
      else inquiries.push(inquiryOf(flag, value));
      i += 2;
      continue;
    }
    if (flag === '/substitute') {
      const values = takeValues(args, i + 1);
      const pairs = substitutionsOf(values);
      if (pairs === null) return `Invalid parameter "${args[i]}"`;
      substitutions.push(...pairs);
      i += 1 + values.length;
      continue;
    }
    if (flag === '/verify') inquiries.push({ kind: 'verify' });
    else if (flag === '/reset') operations.push({ kind: 'reset' });
    else if (flag === '/q') quiet = true;
    else if (flag === '/t') recurse = true;
    else if (flag === '/c') persist = true;
    else if (flag !== '/l') return `Invalid parameter "${args[i]}"`;
    i++;
  }
  if (restore === null && substitutions.length > 0) return 'Invalid parameter "/substitute"';
  return { operations, inquiries, restore, substitutions, quiet, recurse, persist };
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
  const label = ctx.fs.labelOf(path);
  if (label !== null) {
    const flags = [...(label.inherited ? ['I'] : []), ...(label.inherit ?? []), NO_WRITE_UP];
    entries.push(`${labelIdentity(label.level).name}:${flags.map((flag) => `(${flag})`).join('')}`);
  }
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
  if (!account.startsWith('*')) return ctx.userManager.accessEntryName(account);
  return nameOfSid(ctx, account.slice(1));
}

function nameOfSid(ctx: IcaclsContext, sid: string): string | null {
  const local = ctx.userManager.principalNameOf(sid) ?? (/^S-1-/i.test(sid) ? undefined : sid);
  return local === undefined ? ctx.userManager.domainPrincipal(sid)?.account ?? null : ctx.userManager.accessEntryName(local);
}

function sidOfAccount(ctx: IcaclsContext, account: string): string | null {
  if (/^\*S-1-/i.test(account)) return account.slice(1).toUpperCase();
  const name = accountNamed(ctx, account);
  return name === null ? null : sidOfTrustee(ctx, name);
}

function sidOfTrustee(ctx: IcaclsContext, principal: string): string {
  return /^S-1-/i.test(principal) ? principal.toUpperCase() : ctx.sids.sidOf(principal);
}

function relabel(ctx: IcaclsContext, absPath: string, { level, inherit }: Extract<Operation, { kind: 'label' }>): string | null {
  if (!permits(ctx.fs, absPath, ctx.principal, 'take-ownership')) return `${absPath}: ${WIN32_MESSAGES.get(5)}`;
  if (!ctx.mayRelabelAbove && !dominates(ctx.fs.integrityOf(accessIdentities(ctx.principal)), level)) return `${absPath}: ${WIN32_MESSAGES.get(1314)}`;
  ctx.fs.setLabel(absPath, { level, ...(inherit.length > 0 && ctx.fs.isDirectory(absPath) ? { inherit } : {}) });
  return null;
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
  if (operation.kind === 'label') return relabel(ctx, absPath, operation);
  if (operation.kind !== 'owner') delete entry.keepsAclOrder;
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
  if (operations.some(({ kind }) => kind !== 'owner' && kind !== 'label') && !mayChangePermissions(ctx.fs, target.path, ctx.principal)) return denied;
  for (const operation of operations) {
    const error = applyAnnounced(ctx, target.path, operation);
    if (error !== null) return error;
  }
  return null;
}

function inquire(ctx: IcaclsContext, target: Target, inquiries: readonly Inquiry[], found: InquiryFindings): string | null {
  for (const inquiry of inquiries) {
    if (inquiry.kind === 'verify') {
      if (!isCanonical(ctx.fs.aclOf(target.path))) found.lines.push(`${target.shown}: Ace entries not in canonical order.`);
      continue;
    }
    if (inquiry.kind === 'findsid') {
      const wanted = sidOfAccount(ctx, inquiry.account);
      if (wanted === null) return `${inquiry.account}: ${WIN32_MESSAGES.get(1332)}`;
      if (ctx.fs.aclOf(target.path).some((ace) => sidOfTrustee(ctx, ace.principal) === wanted)) found.lines.push(`SID Found: ${target.shown}.`);
      continue;
    }
    const descriptor = ctx.fs.effectiveDescriptorOf(target.path);
    if (descriptor !== null) found.saved.push(relativeName(found.base, target.path), fileSddl({ ...descriptor, sacl: [] }, ctx.sids));
  }
  return null;
}

interface InquiryFindings {
  readonly base: string;
  readonly lines: string[];
  readonly saved: string[];
}

const HERE = '.';

function relativeName(base: string, path: string): string {
  const prefix = joinPath(base, '');
  return path.toLowerCase().startsWith(prefix.toLowerCase()) && path.length > prefix.length ? path.slice(prefix.length) : HERE;
}

function savedBaseOf(ctx: IcaclsContext, name: string): string {
  const spec = splitFileSpec(ctx.fs, ctx.cwd, name);
  if (spec === null) return ctx.cwd;
  return spec.pattern === null ? parentPathOf(spec.directory) || spec.directory : spec.directory;
}

function writeSaved(ctx: IcaclsContext, file: string, saved: readonly string[]): string | null {
  const path = ctx.fs.normalizePath(file, ctx.cwd);
  const written = guardedFileSystem(ctx.fs, ctx.principal).createFile(path, saved.map((line) => `${line}\r\n`).join(''));
  return written.ok ? null : `${file}: ${written.error}`;
}

function substituted(ctx: IcaclsContext, acl: readonly WinACE[], substitutions: readonly Substitution[]): WinACE[] | string {
  const pairs: Array<{ from: string; to: string }> = [];
  for (const { from, to } of substitutions) {
    const former = sidOfAccount(ctx, from);
    const next = accountNamed(ctx, to) ?? (/^\*S-1-/i.test(to) ? to.slice(1) : null);
    if (former === null || next === null) return `${former === null ? from : to}: ${WIN32_MESSAGES.get(1332)}`;
    pairs.push({ from: former, to: next });
  }
  return acl.map((ace) => {
    const pair = pairs.find(({ from }) => from === sidOfTrustee(ctx, ace.principal));
    return pair === undefined ? ace : { ...ace, principal: pair.to };
  });
}

function restoreOne(ctx: IcaclsContext, path: string, shown: string, descriptor: string, substitutions: readonly Substitution[]): string | null {
  const current = ctx.fs.securityDescriptorOf(path);
  if (current === null) return `${shown}: ${WIN32_MESSAGES.get(2)}`;
  if (!mayChangePermissions(ctx.fs, path, ctx.principal)) return `${shown}: ${WIN32_MESSAGES.get(5)}`;
  const stored = fileDaclFrom(descriptor, (sid) => nameOfSid(ctx, sid));
  if (stored === null) return `${shown}: ${WIN32_MESSAGES.get(1336)}`;
  const acl = substituted(ctx, stored.acl.filter((ace) => !ace.inherited), substitutions);
  if (typeof acl === 'string') return acl;
  const previous = ctx.fs.effectiveDescriptorOf(path);
  const { keepsAclOrder: _former, ...kept } = current;
  ctx.fs.applySecurityDescriptor(path, { ...kept, acl, aclProtected: stored.aclProtected, ...(isCanonical(acl) ? {} : { keepsAclOrder: true as const }) });
  if (previous !== null) ctx.descriptorChanged?.(path, previous);
  return null;
}

function restoreAcls(ctx: IcaclsContext, name: string, file: string, request: Request): string {
  const directory = ctx.fs.normalizePath(name, ctx.cwd);
  if (!ctx.fs.isDirectory(directory)) return `${name}: ${WIN32_MESSAGES.get(2)}\n${summary(0, 1)}`;
  const source = guardedFileSystem(ctx.fs, ctx.principal).readFile(ctx.fs.normalizePath(file, ctx.cwd));
  if (!source.ok) return `${file}: ${source.error}\n${summary(0, 1)}`;
  const stored = (source.content ?? '').split(/\r?\n/).filter((line) => line.trim() !== '');
  const work = stored.flatMap((entry, index) => (index % 2 === 0 ? [{ entry, descriptor: stored[index + 1] ?? '' }] : []));
  return report(work, request, ({ entry, descriptor }) => {
    const shown = joinPath(name, entry);
    const error = restoreOne(ctx, ctx.fs.normalizePath(joinPath(directory, entry), ctx.cwd), shown, descriptor, request.substitutions);
    return error === null ? { line: request.quiet ? null : `processed file: ${shown}` } : { error };
  });
}

type Outcome = { readonly error: string } | { readonly line: string | null };

function report<Item>(work: readonly Item[], { persist }: Request, process: (item: Item) => Outcome): string {
  const lines: string[] = [];
  let processed = 0;
  let failures = 0;
  for (const item of work) {
    const outcome = process(item);
    if ('error' in outcome) {
      lines.push(outcome.error);
      failures++;
      if (!persist) break;
      continue;
    }
    processed++;
    if (outcome.line !== null) lines.push(outcome.line);
  }
  return [...lines, summary(processed, failures)].join('\n');
}

export function cmdIcacls(ctx: IcaclsContext, args: string[]): string {
  if (args.length === 0) return USAGE;
  const request = parseOperations(args);
  if (typeof request === 'string') return request;
  if (request.restore !== null) return restoreAcls(ctx, args[0], request.restore, request);
  const targets = targetsOf(ctx, args[0], request.recurse);
  if (targets.length === 0) return `${args[0]}: ${WIN32_MESSAGES.get(2)}\n${summary(0, 1)}`;
  const { operations, inquiries } = request;
  const saves = inquiries.find((inquiry) => inquiry.kind === 'save');
  const found: InquiryFindings = { base: savedBaseOf(ctx, args[0]), lines: [], saved: [] };
  const text = report(targets, request, (target) => {
    found.lines.length = 0;
    const error = processOne(ctx, target, operations) ?? (inquiries.length === 0 ? null : inquire(ctx, target, inquiries, found));
    if (error !== null) return { error };
    if (operations.length === 0 && inquiries.length === 0) return { line: aclLines(ctx, target) };
    const isAnnounced = !request.quiet && (operations.length > 0 || saves !== undefined);
    const lines = [...found.lines, ...(isAnnounced ? [`processed file: ${target.shown}`] : [])];
    return { line: lines.length === 0 ? null : lines.join('\n') };
  });
  const refusal = saves?.kind === 'save' ? writeSaved(ctx, saves.file, found.saved) : null;
  return refusal === null ? text : `${refusal}\n${summary(0, 1)}`;
}
