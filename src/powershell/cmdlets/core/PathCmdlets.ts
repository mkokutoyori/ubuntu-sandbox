/**
 * PathCmdlets — Split-Path, Join-Path, Test-Path, Resolve-Path.
 *
 * Test-Path delegates to the filesystem provider (or testPathHook via runtime).
 */

import { UNAUTHORIZED_OPERATION } from './EventLogCmdlets';
import type { AceInheritFlag } from '@/network/devices/windows/WindowsFileSystem';
import { rightsToken } from '@/network/devices/windows/WinIcacls';
import { getWsmanItem, isWsmanPath, listWsmanItems, newWsmanItem, removeWsmanItem, setWsmanItem, wsmanItemExists } from './WsmanPaths';
import { copyThroughSession } from './SessionCopy';
import type { ICmdlet } from '../ICmdlet';
import { throughDirectory } from './onDirectory';
import type { CmdletContext } from '../CmdletContext';
import type { PSValue } from '@/powershell/runtime/PSEnvironment';
import { isScriptBlockValue } from '@/powershell/parser/PSASTNode';
import { objectTypeGuid } from '@/network/devices/windows/server/ad/schema/directoryGuids';
import { AD_NULL_GUID } from '@/network/devices/windows/server/ad/AdTypes';
import { PSRuntimeError } from '@/powershell/runtime/PSRuntime';
import { declaredAs, psValueToString } from '@/powershell/runtime/PSExpansion';
import { fileDigestHex, fileDigestName } from '@/crypto/hash';
import { commandNotFoundMessage } from '@/powershell/commandNotFound';
import { wildcardToRegex, wildcardMatches, hasWildcard } from '@/powershell/runtime/PSWildcard';
import { parseAttributeNames, isDefaultVisible } from '@/network/devices/windows/fileAttributes';
import { joinPath } from '@/network/devices/windows/WinPathSpec';
import { parentPathOf } from '@/network/devices/windows/windowsPath';
import { FILESYSTEM_QUALIFIER, namedRecord } from '@/powershell/runtime/PSPathInfo';
import { copyOntoItself, directoryExists, driveNotFound, pathNotFound, unauthorizedAccess, type ProviderFailure } from './ProviderFailures';
import {
  CLEAR_CONTENT_REFUSAL, COPY_ACROSS_PROVIDERS, copyNamespaceItem, listNamespace, namespaceExists, namespaceTarget, newNamespaceItem,
  readNamespaceContent, removeNamespaceItems, renameNamespaceItem, resolveNamespacePaths, seekRefusal, setNamespaceItem, writeNamespaceContent,
} from './NamespaceDrives';
import { fileSystemDriveExists, itemNotFound, pathInfoOf, providerPathOf } from './ProviderPaths';
import { registryProviderPath, type RegistryKeyInfo, type RegistryValueType } from '@/network/devices/windows/PSRegistryProvider';
import { parameterNotFound } from '@/powershell/runtime/semantics/PSParameterBinder';
import { DIRECTORY_SECURITY_TYPE, FILE_SECURITY_TYPE, REGISTRY_SECURITY_TYPE } from '@/network/devices/windows/AclView';
import { registryKeyObject, registryNotes, registryRulesFrom, shownRegistryRules, shownRegistryValues, storedRegistryValue } from './RegistryKeyObject';
import {
  certificateProviderPath, isCertificatePath, listCertificatePath, parseCertificatePath, type CertificateListing,
} from '@/network/devices/windows/PSCertificatePaths';
import { certificateObject } from './CertificateObject';
import type { AuditRule, DirEntry, FileAccessRule } from '@/powershell/providers/PSProviders';
import { directoryNotFoundMessage, DotNetIoError, UnauthorizedAccessError, unauthorizedAccessMessage } from '@/powershell/runtime/semantics/DotNetIoMessages';

function isRegistryPath(path: string): boolean {
  return /^(HKLM|HKCU|HKCR|HKU|HKCC):/i.test(path) || /^HKEY_/i.test(path);
}

function certificateObjects(ctx: CmdletContext, path: string): PSValue {
  const pki = ctx.providers.pki;
  const listing: CertificateListing | null = pki === undefined ? null : listCertificatePath(pki, path);
  if (listing === null) {
    ctx.emitFailure(itemNotFound(ctx, path));
    return [];
  }
  if (listing.kind !== 'certificates') {
    return listing.names.map((name) => ({ Name: name, PSChildName: name })) as PSValue;
  }
  const parent = certificateProviderPath(listing.location, listing.store);
  return listing.entries.map((entry) => certificateObject(entry, parent)) as PSValue;
}

const CONTENT_NOT_SUPPORTED = 'Cannot use interface. The IContentCmdletProvider interface is not implemented by this provider.';

function requireRegistryProvider(path: string): void {
  if (isRegistryPath(path)) {
    throw new Error('Registry provider not recognized in this context');
  }
}

/**
 * `HKLM\Logiciel\...` — une ruche, mais sans les deux-points du lecteur
 * PowerShell. `reg.exe` écrit ainsi, PowerShell non : pour lui `HKLM`
 * sans `:` n'est pas un lecteur, et il le dit.
 *
 * Sans ce garde, un tel chemin ne passait aucun des deux tests
 * ci-dessus : l'écriture retombait sur un `return null` muet, et
 * `Set-ItemProperty` rendait la main sans erreur ni effet. Une écriture
 * perdue qui se présente comme réussie est pire qu'un refus.
 */
function hivePathMissingDrive(path: string): boolean {
  return /^(HKLM|HKCU|HKCR|HKU|HKCC)\\/i.test(path);
}

function reportMissingDrive(ctx: CmdletContext, path: string): void {
  ctx.emitFailure(driveNotFound(/^([A-Z]+)\\/i.exec(path)?.[1] ?? path));
}

// ─── Split-Path ───────────────────────────────────────────────────────────

const QUALIFIER = /^([^\\/:]+):/;

function qualifierOf(path: string): string | null {
  const match = QUALIFIER.exec(path);
  return match === null ? null : match[1];
}

function rootedDrive(path: string): string {
  const colon = path.indexOf(':');
  return colon !== -1 && colon + 1 === path.length ? `${path}\\` : path;
}

function trimmedPath(path: string): string {
  return path.replace(/\//g, '\\').replace(/\\+$/, '');
}

function childNameOfProviderPath(path: string): string {
  const trimmed = trimmedPath(path);
  const cut = trimmed.lastIndexOf('\\');
  return cut === -1 ? rootedDrive(trimmed) : trimmed.slice(cut + 1);
}

function withoutQualifier(path: string): string {
  const name = qualifierOf(path);
  return name !== null && path.length > name.length + 1 ? path.slice(name.length + 1) : path;
}

function boundPathOf(item: PSValue): string | undefined {
  const record = item as Record<string, PSValue> | null;
  const named = record?.['FullName'] ?? record?.['PSPath'] ?? record?.['Path'];
  return named === undefined ? undefined : psValueToString(named);
}

export function pathItemOf(item: PSValue): string {
  return boundPathOf(item) ?? psValueToString(item);
}

function listOf(value: PSValue | undefined): PSValue[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

function explicitSources(ctx: CmdletContext): PSValue[] | null {
  const explicit = ctx.named['literalpath'] ?? ctx.named['path'] ?? ctx.positional[0];
  return explicit === undefined ? null : listOf(explicit);
}

function nothingPiped(ctx: CmdletContext): boolean {
  return ctx.pipeInput !== undefined && explicitSources(ctx) === null && listOf(ctx.pipeInput).length === 0;
}

function pathSources(ctx: CmdletContext): PSValue[] {
  return explicitSources(ctx) ?? listOf(ctx.pipeInput);
}

function pathInputs(ctx: CmdletContext): string[] {
  return pathSources(ctx).map(pathItemOf);
}

function explicitPathInputs(ctx: CmdletContext): string[] {
  return (explicitSources(ctx) ?? []).map(pathItemOf);
}

function perPath(ctx: CmdletContext, body: (path: string) => PSValue): PSValue {
  const typed = explicitPathInputs(ctx);
  const results = (typed.length === 0 ? [''] : typed).flatMap(path => listOf(body(locatedPath(ctx, path))));
  return results.length === 0 ? null : results.length === 1 ? results[0] : results;
}

function besidePath(ctx: CmdletContext): PSValue | undefined {
  const pathIsNamed = ctx.named['path'] !== undefined || ctx.named['literalpath'] !== undefined;
  return ctx.positional[pathIsNamed ? 0 : 1];
}

function contentValue(ctx: CmdletContext): PSValue {
  const value = ctx.named['value'] ?? besidePath(ctx) ?? ctx.pipeInput ?? '';
  return Array.isArray(value) ? value.flatMap(entry => (Array.isArray(entry) ? entry : [entry])) : value;
}

function contentPaths(ctx: CmdletContext, fs: FileSystem, typed: string, allowNonexistent: boolean): string[] {
  const absolute = fs.normalizePath(typed, fs.getCwd());
  const globbed = ctx.named['literalpath'] === undefined && hasWildcard(typed);
  const found = globbed ? expandPathSpec(fs, absolute, ctx.named['force'] === true) : fs.exists(absolute) ? [absolute] : [];
  if (found.length === 0 && allowNonexistent && !globbed) return [absolute];
  const kept = survivingGlobbing(ctx, typed, found);
  if (kept.length === 0) ctx.emitFailure(itemNotFound(ctx, absolute));
  return kept;
}

function perContentPath(ctx: CmdletContext, allowNonexistent: boolean, deniedId: string, body: (path: string) => PSValue): PSValue {
  return perPath(ctx, located => {
    const fs = ctx.providers.filesystem;
    if (!fs || located === '' || namespaceTarget(located) !== null || isRegistryPath(located)) return body(located);
    return contentPaths(ctx, fs, located, allowNonexistent).flatMap(path => listOf(unlessDenied(ctx, deniedId, () => body(path))));
  });
}

function unlessDenied(ctx: CmdletContext, deniedId: string, act: () => PSValue): PSValue {
  try {
    return act();
  } catch (error) {
    if (error instanceof DotNetIoError) {
      ctx.emitFailure({
        message: error.message, exceptionType: 'System.IO.IOException', category: 'WriteError',
        errorId: deniedId.replace('UnauthorizedAccessError', 'IOError'), target: error.path,
      });
      return null;
    }
    if (!(error instanceof UnauthorizedAccessError)) throw error;
    ctx.emitFailure(unauthorizedAccess(error.path, deniedId));
    return null;
  }
}

function resolvedPaths(ctx: CmdletContext, typed: string, literal: boolean): string[] {
  const located = locatedPath(ctx, typed);
  const namespace = namespaceTarget(located);
  if (namespace !== null) return resolveNamespacePaths(ctx, namespace);
  if (isRegistryPath(located) && ctx.providers.registry) {
    if (ctx.providers.registry.testPath(located) === true) return [located];
    ctx.emitFailure(itemNotFound(ctx, located));
    return [];
  }
  const fs = ctx.providers.filesystem;
  if (!fs) return [typed];
  const absolute = fs.normalizePath(typed, fs.getCwd());
  const found = !literal && hasWildcard(typed) ? expandPathSpec(fs, absolute) : fs.exists(absolute) ? [absolute] : [];
  if (found.length === 0) ctx.emitFailure(itemNotFound(ctx, absolute));
  return found;
}

export class SplitPathCmdlet implements ICmdlet {
  readonly name = 'split-path';
  readonly displayName = 'Split-Path';
  readonly parameters = ['Path', 'LiteralPath', 'Qualifier', 'NoQualifier', 'Parent', 'Leaf', 'LeafBase', 'Extension', 'Resolve', 'IsAbsolute'] as const;
  readonly parameterValues = { Path: 'path', LiteralPath: 'path' } as const;
  readonly switchParameters = ['Qualifier', 'NoQualifier', 'Parent', 'Leaf', 'LeafBase', 'Extension', 'Resolve', 'IsAbsolute'] as const;
  readonly aliases = [] as const;

  execute(ctx: CmdletContext): PSValue {
    const literal = ctx.named['literalpath'] !== undefined;
    const subjects = pathInputs(ctx).flatMap(typed => (ctx.named['resolve'] === true ? resolvedPaths(ctx, typed, literal) : [typed]));
    const results: PSValue[] = [];
    for (const subject of subjects) {
      const one = this.split(ctx, subject);
      if (one !== undefined) results.push(one);
    }
    return results.length === 0 ? null : results.length === 1 ? results[0] : results;
  }

  private split(ctx: CmdletContext, path: string): PSValue | undefined {
    if (ctx.named['isabsolute'] === true) return qualifierOf(path) !== null;
    if (ctx.named['qualifier'] === true) {
      const name = qualifierOf(path);
      if (name === null) {
        ctx.emitError(`Cannot parse path because path '${path}' does not have a qualifier specified.`);
        return undefined;
      }
      return `${name}:`;
    }
    if (ctx.named['noqualifier'] === true) return withoutQualifier(path);
    if (ctx.named['leaf'] === true || ctx.named['leafbase'] === true || ctx.named['extension'] === true) {
      const leaf = childNameOfProviderPath(path);
      const dot = leaf.lastIndexOf('.');
      if (ctx.named['leafbase'] === true) return dot === -1 ? leaf : leaf.slice(0, dot);
      if (ctx.named['extension'] === true) return dot === -1 ? '' : leaf.slice(dot);
      return leaf;
    }
    return parentPathOf(path);
  }
}

// ─── Join-Path ────────────────────────────────────────────────────────────

export class JoinPathCmdlet implements ICmdlet {
  readonly name = 'join-path';
  readonly parameters = ['Path', 'ChildPath', 'AdditionalChildPath', 'Resolve'] as const;
  readonly switchParameters = ['Resolve'] as const;
  readonly parameterValues = { Path: 'path' } as const;
  readonly aliases = [] as const;

  execute(ctx: CmdletContext): PSValue {
    const parts = [
      ctx.named['path']      ?? ctx.positional[0] ?? '',
      ctx.named['childpath'] ?? ctx.positional[1] ?? '',
    ];
    const p1  = psValueToString(parts[0]).replace(/[\\/]+$/, '');
    const p2  = psValueToString(parts[1]).replace(/^[\\/]+/, '');
    const sep = p1.includes('/') && !p1.includes('\\') ? '/' : '\\';
    return p2 ? `${p1}${sep}${p2}` : p1;
  }
}

// ─── Test-Path ────────────────────────────────────────────────────────────

function hasControlCharacter(text: string): boolean {
  return [...text].some(char => char.charCodeAt(0) < 32);
}

export class TestPathCmdlet implements ICmdlet {
  readonly name = 'test-path';
  readonly parameters = ['Path', 'LiteralPath', 'PathType', 'Filter', 'Include', 'Exclude', 'IsValid', 'Newer', 'OlderThan'] as const;
  readonly switchParameters = ['IsValid'] as const;
  readonly parameterValues = { Path: 'path', LiteralPath: 'path' } as const;
  readonly aliases = [] as const;

  execute(ctx: CmdletContext): PSValue {
    const sources = pathSources(ctx);
    if (sources.every(item => item === null || item === undefined)) {
      ctx.emitError("Test-Path : Cannot bind argument to parameter 'Path' because it is null.");
      return null;
    }
    const answers = sources.map(item => this.exists(ctx, locatedPath(ctx, pathItemOf(item))));
    return answers.length === 1 ? answers[0] : answers;
  }

  private exists(ctx: CmdletContext, path: string): boolean {
    if (!path) return false;

    if (isCertificatePath(path)) {
      return ctx.providers.pki !== undefined && listCertificatePath(ctx.providers.pki, path) !== null;
    }

    if (isWsmanPath(path)) return wsmanItemExists(ctx, path);
    const namespace = namespaceTarget(path);
    if (namespace !== null) return namespaceExists(ctx, namespace);

    if (ctx.providers.registry) {
      if (isRegistryPath(path)) return ctx.providers.registry.testPath(path) ?? false;
    } else {
      requireRegistryProvider(path);
    }

    if (ctx.named['isvalid'] === true) return !/[<>|"]/.test(path) && !hasControlCharacter(path);

    const fs = ctx.providers.filesystem;
    if (!fs) return false;
    const absolute = fs.normalizePath(path, fs.getCwd());
    const found = ctx.named['literalpath'] === undefined && hasWildcard(path) ? expandPathSpec(fs, absolute) : fs.exists(absolute) ? [absolute] : [];
    const kind = ctx.named['pathtype'] !== undefined ? psValueToString(ctx.named['pathtype']).toLowerCase() : 'any';
    return found.length > 0 && found.every(item => kind === 'container' ? fs.isDirectory(item) : kind === 'leaf' ? !fs.isDirectory(item) : true);
  }
}

// ─── Resolve-Path ────────────────────────────────────────────────────────

export class ResolvePathCmdlet implements ICmdlet {
  readonly name = 'resolve-path';
  readonly displayName = 'Resolve-Path';
  readonly parameters = ['Path', 'LiteralPath', 'Relative', 'RelativeBasePath'] as const;
  readonly parameterValues = { Path: 'path', LiteralPath: 'path' } as const;
  readonly switchParameters = ['Relative'] as const;
  readonly aliases = ['rvpa'] as const;

  execute(ctx: CmdletContext): PSValue {
    const fs = ctx.providers.filesystem;
    const literal = ctx.named['literalpath'] !== undefined;
    const relative = ctx.named['relative'] === true;
    const base = ctx.named['relativebasepath'] !== undefined ? psValueToString(ctx.named['relativebasepath']) : fs?.getCwd() ?? '';
    const results: PSValue[] = pathInputs(ctx).flatMap(typed => resolvedPaths(ctx, typed, literal)).map(absolute =>
      relative ? relativePathFrom(base, absolute) : pathInfoOf(ctx, absolute));
    return results.length === 0 ? null : results.length === 1 ? results[0] : results;
  }
}

export class ConvertPathCmdlet implements ICmdlet {
  readonly name = 'convert-path';
  readonly displayName = 'Convert-Path';
  readonly parameters = ['Path', 'LiteralPath'] as const;
  readonly parameterValues = { Path: 'path', LiteralPath: 'path' } as const;
  readonly aliases = ['cvpa'] as const;

  execute(ctx: CmdletContext): PSValue {
    const literal = ctx.named['literalpath'] !== undefined;
    const results: PSValue[] = pathInputs(ctx).flatMap(typed => resolvedPaths(ctx, typed, literal)).map(absolute => providerPathOf(ctx, absolute));
    return results.length === 0 ? null : results.length === 1 ? results[0] : results;
  }
}

function relativePathFrom(base: string, absolute: string): string {
  const from = base.replace(/\\+$/, '').split('\\');
  const to = absolute.replace(/\\+$/, '').split('\\');
  let shared = 0;
  while (shared < from.length && shared < to.length && from[shared].toLowerCase() === to[shared].toLowerCase()) shared++;
  if (shared === 0) return absolute;
  const up = from.length - shared;
  const down = to.slice(shared);
  const prefix = up === 0 ? '.' : Array.from({ length: up }, () => '..').join('\\');
  return down.length === 0 ? prefix : `${prefix}\\${down.join('\\')}`;
}

// ─── Get-ChildItem ────────────────────────────────────────────────────────

function locatedPath(ctx: CmdletContext, typed: string): string {
  return typed === '' ? typed : ctx.runtime.locations.resolve(typed) ?? typed;
}

export class GetChildItemCmdlet implements ICmdlet {
  readonly name = 'get-childitem';
  readonly parameters = ['Path', 'LiteralPath', 'Filter', 'Include', 'Exclude', 'Recurse', 'Depth', 'Force', 'Name', 'Attributes', 'Directory', 'File', 'Hidden', 'ReadOnly', 'System'] as const;
  readonly parameterValues = { Path: 'path', LiteralPath: 'path' } as const;
  readonly displayName = 'Get-ChildItem';
  readonly dynamicParameters = ['Attributes', 'Directory', 'File', 'Hidden', 'ReadOnly', 'System'] as const;
  readonly switchParameters = ['Recurse', 'Force', 'Name', 'Directory', 'File', 'Hidden', 'ReadOnly', 'System'] as const;
  readonly aliases = ['ls', 'dir', 'gci'] as const;

  execute(ctx: CmdletContext): PSValue {
    if (nothingPiped(ctx)) return null;
    const typed = pathInputs(ctx);
    const paths = (typed.length === 0 ? ['.'] : typed).map(path => locatedPath(ctx, path));
    if (paths.length === 1) return this.listing(ctx, paths[0]);
    return paths.flatMap(path => listOf(this.listing(ctx, path)));
  }

  private listing(ctx: CmdletContext, path: string): PSValue {
    const literal = ctx.named['literalpath'] !== undefined;
    const filter  = ctx.named['filter']  ? psValueToString(ctx.named['filter'])  : null;
    const recurse = ctx.named['recurse'] === true || ctx.named['recurse'] === 'true';
    const depth   = ctx.named['depth'] !== undefined ? Number(ctx.named['depth']) : undefined;
    const onlyFiles = ctx.named['file']      === true;
    const onlyDirs  = ctx.named['directory'] === true;
    const nameOnly  = ctx.named['name']      === true;

    if (isRegistryPath(path)) {
      if (!ctx.providers.registry) requireRegistryProvider(path);
      return listRegistryKeys(ctx, path, recurse ? depth ?? Infinity : 0);
    }
    if (isCertificatePath(path)) return certificateObjects(ctx, path);
    if (isWsmanPath(path)) return listWsmanItems(ctx, path);

    const namespace = namespaceTarget(path);
    if (namespace !== null) return listNamespace(ctx, namespace, nameOnly);

    const fs = ctx.providers.filesystem;
    if (!fs) {
      if (path !== '.') ctx.emitFailure(itemNotFound(ctx, path));
      return [];
    }

    const wanted = this.attributeFilter(ctx);
    if (wanted === null) return [];

    const listed = path === '.' ? fs.getCwd() : path;
    const roots = (literal || !hasWildcard(listed) ? [listed] : expandPathSpec(fs, listed))
      .map(root => (root === '.' ? root : fs.normalizePath(root, fs.getCwd())));
    if (roots.length === 0) {
      const searched = parentPathOf(fs.normalizePath(listed, fs.getCwd()));
      if (!hasWildcard(searched) && !fs.exists(searched)) ctx.emitFailure(pathNotFound(searched));
      return [];
    }

    const items: PSValue[] = [];
    const startedFrom = new Map<PSValue, string>();
    for (const root of roots) {
      if (root !== '.' && !fs.exists(root)) {
        ctx.emitFailure(itemNotFound(ctx, root));
        continue;
      }
      const listed = root !== '.' && !fs.isDirectory(root) ? [itemObject(fs, root)] : this.collect(ctx, fs, root, recurse, depth, 0, wanted);
      for (const item of listed) startedFrom.set(item, root);
      items.push(...listed);
    }

    let kept = items;
    if (filter) {
      const pat = wildcardToRegex(filter);
      kept = kept.filter(item => pat.test(psValueToString((item as Record<string, PSValue>)['Name'])));
    }
    const include = patternList(ctx.named['include']);
    if (include.length > 0) {
      kept = kept.filter(item => include.some(
        p => wildcardMatches(p, psValueToString((item as Record<string, PSValue>)['Name']))));
    }
    const exclude = patternList(ctx.named['exclude']);
    if (exclude.length > 0) {
      kept = kept.filter(item => !exclude.some(
        p => wildcardMatches(p, psValueToString((item as Record<string, PSValue>)['Name']))));
    }
    if (onlyFiles) {
      kept = kept.filter(item => !(item as Record<string, PSValue>)['PSIsContainer']);
    }
    if (onlyDirs) {
      kept = kept.filter(item => (item as Record<string, PSValue>)['PSIsContainer']);
    }
    return nameOnly ? kept.map(item => relativeName(item as Record<string, PSValue>, startedFrom.get(item) ?? '')) : kept;
  }

  private attributeFilter(ctx: CmdletContext): ((attrs: ReadonlySet<string>) => boolean) | null {
    const spec = ctx.named['attributes'];
    if (spec !== undefined) {
      const asked = parseAttributeNames(psValueToString(spec));
      if (asked === null) {
        ctx.emitError(`Get-ChildItem : Cannot convert value "${psValueToString(spec)}" to type `
          + `"System.IO.FileAttributes". Invalid attribute name.`);
        return null;
      }
      return attrs => asked.every(a => attrs.has(a));
    }
    const only: string[] = [];
    for (const flag of ['hidden', 'system', 'readonly'] as const) {
      if (ctx.named[flag] === true) only.push(flag);
    }
    if (only.length > 0) return attrs => only.every(a => attrs.has(a));
    if (ctx.named['force'] === true) return () => true;
    return isDefaultVisible;
  }

  private collect(
    ctx: CmdletContext, fs: NonNullable<CmdletContext['providers']['filesystem']>,
    dir: string, recurse: boolean, depth: number | undefined, level: number,
    wanted: (attrs: ReadonlySet<string>) => boolean,
  ): PSValue[] {
    if (fs.readDenied?.(dir) === true) {
      ctx.emitFailure(unauthorizedAccess(dir, 'DirUnauthorizedAccessError'));
      return [];
    }
    const entries = (fs.enumerateDir?.(dir) ?? fs.listDir(dir)).filter(e => wanted(e.attributes ?? new Set<string>()));
    const out: PSValue[] = entries.map(e => entryObject(dir, e));
    if (recurse && (depth === undefined || level < depth)) {
      for (const e of entries) {
        if (e.isDirectory) out.push(...this.collect(ctx, fs, joinPath(dir, e.name), recurse, depth, level + 1, wanted));
      }
    }
    return out;
  }
}

function relativeName(item: Record<string, PSValue>, container: string): PSValue {
  const full = psValueToString(item['FullName'] ?? '');
  const prefix = `${container.replace(/[\\/]+$/, '')}\\`;
  return container !== '' && full.toLowerCase().startsWith(prefix.toLowerCase()) ? full.slice(prefix.length) : item['Name'];
}

const ATTRIBUTE_ORDER = ['readonly', 'hidden', 'system', 'directory', 'archive', 'normal', 'reparsepoint', 'offline', 'notcontentindexed'] as const;

function attributesText(isDirectory: boolean, attributes: ReadonlySet<string>): string {
  const present = new Set(attributes);
  if (isDirectory) present.add('directory');
  return ATTRIBUTE_ORDER.filter(name => present.has(name))
    .map(name => (name === 'readonly' ? 'ReadOnly' : name === 'notcontentindexed' ? 'NotContentIndexed' : name === 'reparsepoint' ? 'ReparsePoint' : name.charAt(0).toUpperCase() + name.slice(1)))
    .join(', ');
}

function renderedAs<T extends object>(record: T, text: () => string): T {
  Object.defineProperty(record, 'toString', { value: text, enumerable: false });
  return record;
}

const DIRECTORY_TYPE = 'System.IO.DirectoryInfo';
const FILE_TYPE = 'System.IO.FileInfo';

function directoryInfo(path: string, shown: 'name' | 'full'): Record<string, PSValue> {
  const isRoot = parentPathOf(path) === '';
  const name = isRoot ? path : baseNameOf(path);
  const record: Record<string, PSValue> = { Name: name, FullName: path, Exists: true, PSIsContainer: true };
  declaredAs(record, DIRECTORY_TYPE);
  renderedAs(record, () => (shown === 'name' ? name : path));
  Object.defineProperty(record, 'Parent', { get: () => (isRoot ? null : directoryInfo(parentPathOf(path), 'name')), enumerable: false });
  return record;
}

function rootOf(path: string): string {
  const letter = /^([A-Za-z]):/.exec(path)?.[1];
  return letter === undefined ? '\\' : `${letter.toUpperCase()}:\\`;
}

function entryObject(dir: string, e: DirEntry, shown: 'name' | 'full' = 'name'): PSValue {
  const fullName = joinPath(dir, e.name);
  const attributes = e.attributes ?? new Set<string>();
  const driveName = (/^([A-Za-z]):/.exec(fullName)?.[1] ?? 'C').toUpperCase();
  const record: Record<string, PSValue> = {
    Name: e.name,
    FullName: fullName,
    Extension: e.isDirectory ? '' : (e.name.includes('.') ? e.name.slice(e.name.lastIndexOf('.')) : ''),
    BaseName: e.isDirectory
      ? e.name
      : (e.name.includes('.') ? e.name.slice(0, e.name.lastIndexOf('.')) : e.name),
    Length: e.isDirectory ? null : e.size,
    Mode: modeOf(e.isDirectory, attributes),
    PSIsContainer: e.isDirectory,
    LastWriteTime: e.mtime,
    CreationTime: e.ctime ?? null,
    Attributes: attributesText(e.isDirectory, attributes),
    IsReadOnly: attributes.has('readonly'),
    Exists: true,
    PSPath: `${FILESYSTEM_QUALIFIER}${fullName}`,
    PSParentPath: `${FILESYSTEM_QUALIFIER}${dir}`,
    PSChildName: e.name,
    PSDrive: namedRecord(driveName, driveName),
    PSProvider: namedRecord('FileSystem', 'Microsoft.PowerShell.Core\\FileSystem'),
  };
  if (e.isDirectory) {
    record['Parent'] = directoryInfo(dir, 'name');
    record['Root'] = directoryInfo(rootOf(fullName), 'full');
  } else {
    record['Directory'] = directoryInfo(dir, 'full');
    record['DirectoryName'] = dir;
  }
  declaredAs(record, e.isDirectory ? DIRECTORY_TYPE : FILE_TYPE);
  renderedAs(record, () => (shown === 'name' ? e.name : fullName));
  return record;
}

function modeOf(isDirectory: boolean, attrs: ReadonlySet<string>): string {
  return [
    attrs.has('reparsepoint') ? 'l' : isDirectory ? 'd' : '-',
    attrs.has('archive') ? 'a' : '-',
    attrs.has('readonly') ? 'r' : '-',
    attrs.has('hidden') ? 'h' : '-',
    attrs.has('system') ? 's' : '-',
  ].join('');
}

// ─── Get-Content ─────────────────────────────────────────────────────────

export class GetContentCmdlet implements ICmdlet {
  readonly name = 'get-content';
  readonly displayName = 'Get-Content';
  readonly parameters = ['Path', 'LiteralPath', 'ReadCount', 'TotalCount', 'First', 'Head', 'Tail', 'Last', 'Filter', 'Include', 'Exclude', 'Force', 'Raw', 'Encoding', 'Delimiter', 'Wait', 'Stream', 'AsByteStream'] as const;
  readonly dynamicParameters = ['Raw', 'Encoding', 'Delimiter', 'Wait', 'Stream', 'AsByteStream'] as const;
  readonly switchParameters = ['Force', 'Raw', 'Wait', 'AsByteStream'] as const;
  readonly parameterValues = { Path: 'path', LiteralPath: 'path' } as const;
  readonly aliases = ['cat', 'type', 'gc'] as const;

  execute(ctx: CmdletContext): PSValue {
    const fs = ctx.providers.filesystem;
    if (!fs) return null;
    if (ctx.named['stream'] !== undefined) {
      ctx.emitError('Get-Content : -Stream is not supported in this simulator: '
        + 'the file system has no alternate data streams.');
      return null;
    }
    if (ctx.named['wait'] === true) {
      ctx.emitError('Get-Content : -Wait is not supported in this simulator: '
        + 'the engine is synchronous, so a file cannot be followed as it grows.');
      return null;
    }

    const literal = ctx.named['literalpath'];
    const specs = (literal !== undefined
      ? pathListOf(literal)
      : pathListOf(ctx.named['path'] ?? ctx.positional[0] ?? '')).map(spec => locatedPath(ctx, spec));
    if (specs.length === 0) return null;

    const namespace = namespaceTarget(specs[0]);
    if (namespace !== null) return readNamespaceContent(ctx, namespace);
    if (isRegistryPath(specs[0])) {
      ctx.emitError(CONTENT_NOT_SUPPORTED);
      return null;
    }

    const targets: string[] = [];
    for (const spec of specs) {
      const matched = literal !== undefined ? [spec] : expandPathSpec(fs, spec);
      if (matched.length === 0) {
        missingPath(ctx, fs, spec);
        continue;
      }
      targets.push(...matched);
    }
    if (targets.length === 0) return null;

    let text = '';
    for (const target of targets) {
      try { text += fs.readFile(target); }
      catch (error) {
        if (error instanceof UnauthorizedAccessError) ctx.emitFailure(unauthorizedAccess(error.path, 'GetContentReaderUnauthorizedAccessError'));
        else if (error instanceof DotNetIoError) ctx.emitError(`Get-Content: ${error.message}`);
        else missingPath(ctx, fs, target);
      }
    }

    if (ctx.named['asbytestream'] === true) {
      return [...text].map(ch => ch.charCodeAt(0)) as unknown as PSValue;
    }
    if (ctx.named['raw'] === true || ctx.named['raw'] === 'true') return text;

    const delimiter = ctx.named['delimiter'] !== undefined
      ? psValueToString(ctx.named['delimiter']) : null;
    let pieces = delimiter !== null && delimiter !== ''
      ? text.split(delimiter)
      : text.split(/\r?\n/);
    if (pieces.length > 0 && pieces[pieces.length - 1] === '') pieces.pop();

    const head = firstNumberOf(ctx, ['totalcount', 'first', 'head']);
    const tail = firstNumberOf(ctx, ['tail', 'last']);
    if (tail !== undefined) pieces = pieces.slice(Math.max(0, pieces.length - tail));
    else if (head !== undefined) pieces = pieces.slice(0, head);

    if (Number(ctx.named['readcount'] ?? -1) === 0) return pieces as unknown as PSValue;
    if (pieces.length === 1) return pieces[0] as PSValue;
    return pieces as unknown as PSValue;
  }
}

function pathListOf(value: PSValue): string[] {
  if (value === undefined || value === null) return [];
  return (Array.isArray(value) ? value : [value]).map(psValueToString).filter(p => p !== '');
}

function firstNumberOf(ctx: CmdletContext, keys: readonly string[]): number | undefined {
  for (const key of keys) {
    if (ctx.named[key] !== undefined) return Number(ctx.named[key]);
  }
  return undefined;
}

// ─── Set-Content ─────────────────────────────────────────────────────────

export class SetContentCmdlet implements ICmdlet {
  readonly name = 'set-content';
  readonly parameters = ['Path', 'LiteralPath', 'Value', 'Force', 'Encoding', 'PassThru', 'NoNewline', 'Stream', 'Filter', 'Include', 'Exclude', 'WhatIf'] as const;
  readonly switchParameters = ['Force', 'PassThru', 'NoNewline'] as const;
  readonly parameterValues = { Path: 'path', LiteralPath: 'path' } as const;
  readonly aliases = ['sc'] as const;

  execute(ctx: CmdletContext): PSValue {
    return perContentPath(ctx, true, 'GetContentWriterUnauthorizedAccessError', path => this.write(ctx, path));
  }

  private write(ctx: CmdletContext, path: string): PSValue {
    const raw   = contentValue(ctx);
    const fs = ctx.providers.filesystem;
    if (!fs) return null;
    // PowerShell Set-Content treats each input value as its own line; an
    // array/pipeline writes one value per line (NOT space-joined).
    const lines = Array.isArray(raw) ? raw.map(v => psValueToString(v)) : [psValueToString(raw)];
    const noNewline = ctx.named['nonewline'] === true || ctx.named['nonewline'] === 'true';
    const namespace = namespaceTarget(path);
    if (isRegistryPath(path)) {
      ctx.emitError(CONTENT_NOT_SUPPORTED);
      return null;
    }
    if (!ctx.shouldProcess(`Path: ${namespace !== null ? path : fs.normalizePath(path, fs.getCwd())}`, 'Set Content')) return null;
    if (namespace !== null) writeNamespaceContent(ctx, namespace, Array.isArray(raw) ? raw : [raw]);
    else fs.writeFile(path, noNewline ? lines.join('') : `${lines.join('\n')}\n`);
    if (ctx.named['passthru'] === true || ctx.named['passthru'] === 'true') {
      return lines.length === 1 ? lines[0] : (lines as unknown as PSValue);
    }
    return null;
  }
}

// ─── Clear-Content ───────────────────────────────────────────────────────

export class ClearContentCmdlet implements ICmdlet {
  readonly name = 'clear-content';
  readonly parameters = ['Path', 'LiteralPath', 'Force', 'Stream', 'Filter', 'Include', 'Exclude', 'WhatIf'] as const;
  readonly switchParameters = ['Force'] as const;
  readonly parameterValues = { Path: 'path', LiteralPath: 'path' } as const;
  readonly aliases = ['clc'] as const;

  execute(ctx: CmdletContext): PSValue {
    return perContentPath(ctx, false, 'ClearContentUnauthorizedAccessError', path => this.clear(ctx, path));
  }

  private clear(ctx: CmdletContext, path: string): PSValue {
    if (path === '') {
      ctx.emitError("Clear-Content : Cannot bind argument to parameter 'Path' because it is an empty string.");
      return null;
    }
    if (namespaceTarget(path) !== null || isRegistryPath(path)) {
      ctx.emitError(namespaceTarget(path) !== null ? CLEAR_CONTENT_REFUSAL : CONTENT_NOT_SUPPORTED);
      return null;
    }
    const fs = ctx.providers.filesystem;
    if (!fs) return null;
    if (!ctx.shouldProcess(`Item: ${fs.normalizePath(path, fs.getCwd())}`, 'Clear Content')) return null;
    fs.writeFile(path, '');
    return null;
  }
}

// ─── Add-Content ─────────────────────────────────────────────────────────

export class AddContentCmdlet implements ICmdlet {
  readonly name = 'add-content';
  readonly parameters = ['Path', 'LiteralPath', 'Value', 'Force', 'Encoding', 'PassThru', 'NoNewline', 'Stream', 'Filter', 'Include', 'Exclude', 'WhatIf'] as const;
  readonly switchParameters = ['Force', 'PassThru', 'NoNewline'] as const;
  readonly parameterValues = { Path: 'path', LiteralPath: 'path' } as const;
  readonly aliases = ['ac'] as const;

  execute(ctx: CmdletContext): PSValue {
    return perContentPath(ctx, true, 'GetContentWriterUnauthorizedAccessError', path => this.append(ctx, path));
  }

  private append(ctx: CmdletContext, path: string): PSValue {
    const raw   = contentValue(ctx);
    const fs = ctx.providers.filesystem;
    if (!fs) return null;
    const namespace = namespaceTarget(path);
    if (namespace !== null || isRegistryPath(path)) {
      ctx.emitError(namespace !== null ? seekRefusal(namespace) : CONTENT_NOT_SUPPORTED);
      return null;
    }
    if (!ctx.shouldProcess(`Path: ${fs.normalizePath(path, fs.getCwd())}`, 'Add Content')) return null;
    const lines = Array.isArray(raw) ? raw.map(v => psValueToString(v)) : [psValueToString(raw)];
    // PowerShell Add-Content treats each input value as a line and ensures the
    // file ends with a trailing newline so subsequent appends start fresh.
    const existing = (() => { try { return fs.readFile(path); } catch { return ''; } })();
    const needsLeadingNl = existing.length > 0 && !/[\r\n]$/.test(existing);
    const payload = (needsLeadingNl ? '\n' : '') + lines.join('\n') + '\n';
    fs.appendFile(path, payload);
    return null;
  }
}

// ─── New-Item ─────────────────────────────────────────────────────────────

type FileSystemItemType = 'directory' | 'file' | 'symboliclink' | 'junction' | 'hardlink';

const ITEM_TYPE_WORDS: ReadonlyArray<readonly [string, FileSystemItemType]> = [
  ['directory', 'directory'],
  ['container', 'directory'],
  ['file', 'file'],
  ['symboliclink', 'symboliclink'],
  ['junction', 'junction'],
  ['hardlink', 'hardlink'],
];

const UNKNOWN_ITEM_TYPE = 'The type is not a known type for the file system. Only "file","directory" or "symboliclink" can be specified.';

function fileSystemItemType(typed: string): FileSystemItemType | null {
  if (typed === '') return 'file';
  return ITEM_TYPE_WORDS.find(([word]) => wildcardMatches(`${typed}*`, word))?.[1] ?? null;
}

function childPath(ctx: CmdletContext, container: string, name: string): string {
  const parent = locatedPath(ctx, container === '' ? '.' : container);
  return `${parent.replace(/[\\/]+$/, '')}\\${name}`;
}

function providerFailure(ctx: CmdletContext, command: string, failure: ProviderFailure): null {
  ctx.emitFailure(failure, command);
  return null;
}

function alreadyExistsText(target: string): string {
  return `Cannot create '${target}' because a file or directory with the same name already exists.`;
}

function argumentNameSuffix(parameter: string): string {
  return ` (Parameter '${parameter}')`;
}

const IO_FAILURE = { exceptionType: 'System.IO.IOException', category: 'WriteError', errorId: 'NewItemIOError' } as const;

const ioFailure = (error: unknown, target: string, deniedId = 'NewItemUnauthorizedAccessError'): ProviderFailure => (error instanceof UnauthorizedAccessError ? unauthorizedAccess(error.path, deniedId) : {
  ...IO_FAILURE, message: error instanceof Error ? error.message : String(error), target,
});

function newItems(ctx: CmdletContext, typedType: string): PSValue {
  const containers = pathInputs(ctx);
  const name = ctx.named['name'] === undefined ? '' : psValueToString(ctx.named['name']);
  if (containers.length === 0 && ctx.named['name'] === undefined) {
    ctx.emitError('New-Item : Cannot process command because of one or more missing mandatory parameters: Path.');
    return null;
  }
  const created = (containers.length === 0 ? [''] : containers)
    .map(container => createItem(ctx, name === '' ? locatedPath(ctx, container) : childPath(ctx, container, name), typedType))
    .filter(item => item !== null);
  return created.length === 0 ? null : created.length === 1 ? created[0] : created;
}

export class NewItemCmdlet implements ICmdlet {
  readonly name = 'new-item';
  readonly parameters = [
    'Path', 'Name', 'ItemType', 'Value', 'Force', 'Transport', 'Address', 'CertificateThumbPrint', 'HostName', 'Port', 'WhatIf',
  ] as const;
  readonly switchParameters = ['Force'] as const;
  readonly parameterValues = { Path: 'path' } as const;
  readonly aliases = ['ni'] as const;

  execute(ctx: CmdletContext): PSValue {
    return newItems(ctx, psValueToString(ctx.named['itemtype'] ?? ctx.named['type'] ?? ''));
  }
}

function reportRegistryFailure(ctx: CmdletContext, failure: string): null {
  if (failure !== '') ctx.emitError(failure.replace(/^([A-Za-z]+-[A-Za-z]+) :/, '$1:'));
  return null;
}

function readableRegistryKey(ctx: CmdletContext, path: string): RegistryKeyInfo | null {
  const registry = ctx.providers.registry;
  const info = registry?.keyInfo(path) ?? null;
  if (registry === undefined || info === null) {
    ctx.emitFailure(itemNotFound(ctx, path));
    return null;
  }
  const refusal = registry.readRefusal(path);
  if (refusal !== null) ctx.emitError(refusal);
  return refusal === null ? info : null;
}

function registryKeyAt(ctx: CmdletContext, path: string): PSValue {
  const info = readableRegistryKey(ctx, path);
  return info === null ? null : registryKeyObject(info);
}

function listRegistryKeys(ctx: CmdletContext, path: string, depth: number): PSValue[] {
  const parent = readableRegistryKey(ctx, path);
  if (parent === null) return [];
  return (ctx.providers.registry?.childKeyInfos(path) ?? []).flatMap((info) => [
    registryKeyObject(info), ...(depth > 0 ? listRegistryKeys(ctx, info.fullName, depth - 1) : []),
  ]);
}

function createItem(ctx: CmdletContext, path: string, typedType: string): PSValue {
  const force = ctx.named['force'] === true;
  if (isWsmanPath(path)) return newWsmanItem(ctx, path);
  const namespace = namespaceTarget(path);
  if (namespace !== null) {
    if (!ctx.shouldProcess(`Item: ${namespace.pattern} Type: ${typedType} Value: ${psValueToString(ctx.named['value'] ?? '')}`, 'New Item')) return null;
    return newNamespaceItem(ctx, namespace, ctx.named['value'], force);
  }

  if (isRegistryPath(path)) {
    if (!ctx.providers.registry) requireRegistryProvider(path);
    if (!ctx.shouldProcess(`Item: ${registryProviderPath(path)}`, 'New Item')) return null;
    const refusal = ctx.providers.registry.newItem(path, force);
    if (refusal !== '') return reportRegistryFailure(ctx, refusal);
    const value = ctx.named['value'];
    if (value !== undefined) {
      const failure = ctx.providers.registry.setItemProperty(path, '(default)', psValueToString(value));
      if (failure !== '') ctx.emitError(failure);
    }
    return registryKeyAt(ctx, path);
  }

  const fs = ctx.providers.filesystem;
  if (!fs) return null;
  const kind = fileSystemItemType(typedType);
  if (kind === null) {
    return providerFailure(ctx, 'New-Item', {
      message: `${UNKNOWN_ITEM_TYPE}${argumentNameSuffix('type')}`,
      exceptionType: 'System.Management.Automation.ParentContainsErrorRecordException',
      errorId: 'Argument',
      category: 'InvalidArgument',
      target: null,
    });
  }
  if (kind === 'symboliclink' || kind === 'hardlink' || kind === 'junction') {
    ctx.emitError(`New-Item : -ItemType ${kind} is not supported in this simulator: `
      + 'the file system has no links.');
    return null;
  }
  const absolute = fs.normalizePath(path, fs.getCwd());
  const drive = /^([A-Za-z]):/.exec(absolute)?.[1];
  if (drive !== undefined && !fileSystemDriveExists(ctx, drive)) return providerFailure(ctx, 'New-Item', driveNotFound(drive.toUpperCase()));
  if (kind === 'directory') {
    if (!force && fs.exists(absolute)) {
      return providerFailure(ctx, 'New-Item', directoryExists(absolute));
    }
    if (!ctx.shouldProcess(`Destination: ${absolute}`, 'Create Directory')) return null;
    try {
      fs.createDir(absolute);
    } catch (error) {
      return providerFailure(ctx, 'New-Item', ioFailure(error, absolute, 'CreateDirectoryUnauthorizedAccessError'));
    }
    return itemObject(fs, absolute);
  }
  if (!force && fs.exists(absolute)) {
    return providerFailure(ctx, 'New-Item', { ...IO_FAILURE, message: `The file '${absolute}' already exists.`, target: absolute });
  }
  if (!ctx.shouldProcess(`Destination: ${absolute}`, 'Create File')) return null;
  try {
    if (force) fs.createDir(parentPathOf(absolute));
    fs.createFile(absolute);
    if (ctx.named['value'] !== undefined) fs.writeFile(absolute, psValueToString(ctx.named['value']));
  } catch (error) {
    return providerFailure(ctx, 'New-Item', ioFailure(error, absolute));
  }
  return itemObject(fs, absolute);
}

// ─── Remove-Item ─────────────────────────────────────────────────────────

const REMOVE_ACCESS_TEXT = 'You do not have sufficient access rights to perform this operation or the item is hidden, system, or read only.';

const removalFailure = (path: string, reason: string, errorId: string, category: string): ProviderFailure => ({
  message: `Cannot remove item ${path}: ${reason}`,
  exceptionType: 'System.IO.IOException',
  errorId,
  category,
  target: path,
});

const removalInUse = (path: string): ProviderFailure => ({
  message: `Cannot remove the item at '${path}' because it is in use.`,
  exceptionType: 'System.Management.Automation.PSInvalidOperationException',
  errorId: 'InvalidOperation',
  category: 'InvalidOperation',
  target: null,
});

const directoryNotEmpty = (path: string): ProviderFailure => ({
  message: `Directory ${path} cannot be removed because it is not empty.`,
  exceptionType: 'System.IO.IOException',
  errorId: 'DirectoryNotEmpty',
  category: 'WriteError',
  target: path,
});

class Removal {
  constructor(
    private readonly ctx: CmdletContext,
    private readonly fs: FileSystem,
    private readonly force: boolean,
  ) {}

  private protectedFromRemoval(path: string): boolean {
    const attributes = this.fs.attributesOf?.(path);
    return attributes !== undefined && attributes !== null && ['hidden', 'system', 'readonly'].some(name => attributes.has(name));
  }

  private entry(path: string): boolean {
    if (!this.force && this.protectedFromRemoval(path)) {
      this.ctx.emitFailure(removalFailure(path, REMOVE_ACCESS_TEXT, 'RemoveFileSystemItemUnAuthorizedAccess', 'PermissionDenied'));
      return false;
    }
    try {
      this.fs.remove(path, false);
      return true;
    } catch (error) {
      this.ctx.emitFailure(removalFailure(path, error instanceof Error ? error.message : String(error), 'RemoveFileSystemItemIOError', 'WriteError'));
      return false;
    }
  }

  file(path: string): boolean {
    return this.ctx.shouldProcess(path, 'Remove File') && this.entry(path);
  }

  directory(path: string, recurse: boolean, root: boolean): boolean {
    if ((root || recurse) && !this.ctx.shouldProcess(path, 'Remove Directory')) return false;
    const children = this.fs.listDir(path);
    for (const child of children.filter(entry => entry.isDirectory)) this.directory(joinPath(path, child.name), recurse, false);
    const filter = this.ctx.named['filter'] === undefined ? null : psValueToString(this.ctx.named['filter']);
    for (const child of children.filter(entry => !entry.isDirectory && (filter === null || wildcardMatches(filter, entry.name)))) {
      if (recurse) this.file(joinPath(path, child.name));
      else this.entry(joinPath(path, child.name));
    }
    if (!this.force && this.fs.listDir(path).length > 0) {
      this.ctx.emitFailure(directoryNotEmpty(path));
      return false;
    }
    return this.entry(path);
  }

  matching(directory: string): number {
    let left = 0;
    for (const child of this.fs.listDir(directory)) {
      const full = joinPath(directory, child.name);
      if (!nameSurvivesFilters(this.ctx, child.name)) {
        left += 1;
      } else if (child.isDirectory) {
        this.directory(full, false, true);
      } else {
        this.file(full);
      }
      if (child.isDirectory && this.fs.exists(full)) left += this.matching(full);
    }
    return left;
  }
}

export class RemoveItemCmdlet implements ICmdlet {
  readonly name = 'remove-item';
  readonly displayName = 'Remove-Item';
  readonly closedParameterSet = true as const;
  readonly parameters = ['Path', 'LiteralPath', 'Filter', 'Include', 'Exclude', 'Recurse', 'Force', 'Stream', 'WhatIf', 'Confirm', 'Credential'] as const;
  readonly switchParameters = ['Recurse', 'Force'] as const;
  readonly parameterValues = { Path: 'path', LiteralPath: 'path' } as const;
  readonly aliases = ['rm', 'del', 'ri', 'rmdir', 'erase', 'rd'] as const;

  execute(ctx: CmdletContext): PSValue {
    const recurse = ctx.named['recurse'] === true;

    if (nothingPiped(ctx)) return null;
    const targets = pathInputs(ctx);
    if (targets.length === 0) return null;

    for (const path of targets.map(target => locatedPath(ctx, target))) {
      if (path === '') {
        ctx.emitError("Remove-Item : Cannot bind argument to parameter 'Path' because it is an empty string.");
        continue;
      }
      if (isWsmanPath(path)) {
        removeWsmanItem(ctx, path);
        continue;
      }
      if (isCertificatePath(path)) {
        this.removeCertificate(ctx, path);
        continue;
      }
      const namespace = namespaceTarget(path);
      if (namespace !== null) {
        removeNamespaceItems(ctx, namespace);
        continue;
      }
      if (isRegistryPath(path)) {
        if (!ctx.providers.registry) requireRegistryProvider(path);
        if (!ctx.shouldProcess(`Item: ${registryProviderPath(path)}`, 'Remove Key')) continue;
        const failure = ctx.providers.registry.removeItem(path, recurse);
        if (failure !== '') ctx.emitError(failure);
        continue;
      }
      const fs = ctx.providers.filesystem;
      if (!fs) return null;
      this.removeFromFileSystem(ctx, fs, path, recurse);
    }
    return null;
  }

  private removeCertificate(ctx: CmdletContext, path: string): void {
    const pki = ctx.providers.pki;
    const listing = pki === undefined ? null : listCertificatePath(pki, path);
    if (pki === undefined || listing === null || listing.kind !== 'certificates' || parseCertificatePath(path).thumbprint === null) {
      ctx.emitFailure(itemNotFound(ctx, path));
      return;
    }
    for (const entry of listing.entries) {
      if (!ctx.shouldProcess(`Item: ${certificateProviderPath(listing.location, listing.store)}\\${entry.thumbprint}`, 'Remove Certificate')) continue;
      pki.removeCertificate(listing.location, listing.store, entry.thumbprint);
    }
  }

  private removeFromFileSystem(ctx: CmdletContext, fs: FileSystem, path: string, recurse: boolean): void {
    const absolute = fs.normalizePath(path, fs.getCwd());
    const wildcard = ctx.named['literalpath'] === undefined && hasWildcard(path);
    const found = wildcard ? expandPathSpec(fs, absolute, ctx.named['force'] === true) : fs.exists(absolute) ? [absolute] : [];
    if (!wildcard && found.length === 0) {
      missingPath(ctx, fs, path);
      return;
    }
    const removal = new Removal(ctx, fs, ctx.named['force'] === true);
    const narrowed = ctx.named['include'] !== undefined || ctx.named['exclude'] !== undefined;
    for (const item of recurse ? found : found.filter(candidate => nameSurvivesFilters(ctx, baseNameOf(candidate)))) {
      if (ctx.runtime.locations.foreign === null && insideDirectory(fs.getCwd(), item)) {
        ctx.emitFailure(removalInUse(item));
        continue;
      }
      if (!fs.isDirectory(item)) {
        removal.file(item);
      } else if (!recurse && fs.listDir(item).length > 0) {
        ctx.emitError(`Remove-Item : The item at ${item} has children and the Recurse `
          + `parameter was not specified. If you continue, all children will be removed with `
          + `the item. It is a directory.`);
      } else if (recurse && narrowed) {
        if (removal.matching(item) === 0 && nameSurvivesFilters(ctx, baseNameOf(item))) removal.directory(item, false, true);
      } else {
        removal.directory(item, recurse, true);
      }
    }
  }
}

// ─── Copy-Item ────────────────────────────────────────────────────────────

const COPY_TO_LEAF = 'Container cannot be copied onto existing leaf item.';
const COPY_TO_CONTAINER = 'Container cannot be copied to another container. The -Recurse or -Container parameter is not specified.';

interface Branch {
  readonly name: string;
  readonly directory: boolean;
  readonly children: readonly Branch[];
}

function branchesOf(fs: FileSystem, path: string): Branch[] {
  return fs.listDir(path).map(entry => ({
    name: entry.name,
    directory: entry.isDirectory,
    children: entry.isDirectory ? branchesOf(fs, joinPath(path, entry.name)) : [],
  }));
}

const copyArgumentFailure = (ctx: CmdletContext, message: string, errorId: string, target: string): ProviderFailure => ({
  message: `${message}${argumentNameSuffix('path')}`,
  exceptionType: 'System.ArgumentException',
  errorId,
  category: 'InvalidArgument',
  target,
});

const copyFileFailure = (source: string, message: string, exceptionType: string, access: boolean): ProviderFailure => ({
  message,
  exceptionType,
  errorId: access ? 'CopyFileInfoItemUnauthorizedAccessError' : 'CopyFileInfoItemIOError',
  category: access ? 'PermissionDenied' : 'WriteError',
  target: source,
  targetType: 'FileInfo',
});

class Copier {
  private readonly produced: PSValue[] = [];

  constructor(
    private readonly ctx: CmdletContext,
    private readonly fs: FileSystem,
    private readonly force: boolean,
  ) {}

  output(): PSValue {
    return this.produced.length === 0 ? null : this.produced.length === 1 ? this.produced[0] : this.produced;
  }

  isContainer(path: string): boolean {
    return this.fs.exists(path) && this.fs.isDirectory(path);
  }

  private same(first: string, second: string): boolean {
    return this.fs.normalizePath(first, this.fs.getCwd()).toLowerCase() === this.fs.normalizePath(second, this.fs.getCwd()).toLowerCase();
  }

  private emit(path: string): void {
    if (this.ctx.named['passthru'] === true) this.produced.push(itemObject(this.fs, path));
  }

  private created(path: string): void {
    if (!this.force && this.fs.exists(path)) {
      this.ctx.emitFailure(directoryExists(path));
      return;
    }
    if (!this.ctx.shouldProcess(`Destination: ${path}`, 'Create Directory')) return;
    if (this.fs.exists(path) && !this.fs.isDirectory(path)) return;
    try {
      this.fs.createDir(path);
    } catch (error) {
      this.ctx.emitFailure(ioFailure(error, path, 'CopyDirectoryInfoItemUnauthorizedAccessError'));
      return;
    }
    this.emit(path);
  }

  private blocksOverwrite(target: string): boolean {
    const attributes = this.fs.attributesOf?.(target);
    return attributes !== undefined && attributes !== null && (attributes.has('readonly') || attributes.has('hidden'));
  }

  private leaf(source: string, destination: string): void {
    const name = baseNameOf(source);
    const target = this.isContainer(destination) ? joinPath(destination, name) : destination;
    if (this.same(target, source)) {
      this.ctx.emitFailure(copyOntoItself(target));
      return;
    }
    if (patternList(this.ctx.named['exclude']).some(pattern => wildcardMatches(pattern, name))) return;
    if (!this.ctx.shouldProcess(`Item: ${source} Destination: ${target}`, 'Copy File')) return;
    const denied = unauthorizedAccessMessage(target);
    if (this.fs.exists(target) && (this.fs.isDirectory(target) || (!this.force && this.blocksOverwrite(target)))) {
      this.ctx.emitFailure(copyFileFailure(source, denied, 'System.UnauthorizedAccessException', true));
      return;
    }
    const parent = parentPathOf(target);
    if (parent !== '' && !this.isContainer(parent)) {
      this.ctx.emitFailure(copyFileFailure(source, directoryNotFoundMessage(target), 'System.IO.DirectoryNotFoundException', false));
      return;
    }
    if (this.force && this.blocksOverwrite(target)) this.fs.clearAttributes?.(target, ['readonly', 'hidden']);
    try {
      this.fs.copy(source, target);
    } catch (error) {
      this.ctx.emitFailure(copyFileFailure(source, error instanceof Error ? error.message : String(error), 'System.IO.IOException', false));
      return;
    }
    this.emit(target);
  }

  private directory(source: string, destination: string, branches: readonly Branch[] | null): void {
    const target = this.isContainer(destination) ? joinPath(destination, baseNameOf(source)) : destination;
    if (!this.ctx.shouldProcess(`Item: ${source} Destination: ${target}`, 'Copy Directory')) return;
    this.created(target);
    if (branches === null) return;
    const filter = this.ctx.named['filter'] === undefined ? null : psValueToString(this.ctx.named['filter']);
    for (const branch of branches.filter(entry => !entry.directory && (filter === null || wildcardMatches(filter, entry.name)))) {
      this.leaf(joinPath(source, branch.name), target);
    }
    for (const branch of branches.filter(entry => entry.directory)) {
      this.directory(joinPath(source, branch.name), target, branch.children);
    }
  }

  private item(source: string, destination: string, recurse: boolean): void {
    if (this.same(source, destination)) {
      this.ctx.emitFailure(copyOntoItself(source));
      return;
    }
    if (this.fs.isDirectory(source)) this.directory(source, destination, recurse ? branchesOf(this.fs, source) : null);
    else this.leaf(source, destination);
  }

  private flatten(source: string, destination: string): void {
    const walk = (base: string, branches: readonly Branch[]): void => {
      for (const branch of branches) this.item(joinPath(base, branch.name), destination, false);
      for (const branch of branches.filter(entry => entry.directory)) walk(joinPath(base, branch.name), branch.children);
    };
    walk(source, branchesOf(this.fs, source));
  }

  source(source: string, destination: string, destinationIsContainer: boolean, recurse: boolean, container: boolean): void {
    if (!this.fs.isDirectory(source)) {
      this.item(source, destination, recurse);
    } else if (!destinationIsContainer) {
      if (this.fs.exists(destination)) this.ctx.emitFailure(copyArgumentFailure(this.ctx, COPY_TO_LEAF, 'CopyContainerItemToLeafError', source));
      else this.item(source, destination, recurse);
    } else if (!container && !recurse) {
      this.ctx.emitFailure(copyArgumentFailure(this.ctx, COPY_TO_CONTAINER, 'CopyContainerToContainerWithoutRecurseOrContainer', source));
    } else if (!container) {
      this.flatten(source, destination);
    } else {
      this.item(source, destination, recurse);
    }
  }
}

export class CopyItemCmdlet implements ICmdlet {
  readonly name = 'copy-item';
  readonly closedParameterSet = true as const;
  readonly displayName = 'Copy-Item';
  readonly parameters = ['Path', 'LiteralPath', 'Destination', 'Filter', 'Include', 'Exclude', 'Recurse', 'Force', 'PassThru', 'Container', 'WhatIf', 'Confirm', 'Credential', 'ToSession', 'FromSession'] as const;
  readonly dynamicParameters = ['ToSession', 'FromSession'] as const;
  readonly switchParameters = ['Recurse', 'Force', 'PassThru', 'Container'] as const;
  readonly parameterValues = { Path: 'path', LiteralPath: 'path', Destination: 'path' } as const;
  readonly aliases = ['cp', 'copy', 'cpi'] as const;

  execute(ctx: CmdletContext): PSValue {
    const fs = ctx.providers.filesystem;
    if (!fs) return null;
    if (nothingPiped(ctx)) return null;
    const literal = ctx.named['literalpath'] !== undefined;
    const specs = pathInputs(ctx);
    if (specs.length === 0) {
      ctx.emitError('Copy-Item : Cannot process command because of one or more missing mandatory parameters: Path.');
      return null;
    }
    if (specs.includes('')) {
      ctx.emitError("Copy-Item : Cannot bind argument to parameter 'Path' because it is an empty string.");
      return null;
    }
    const typedDestination = ctx.named['destination'] ?? besidePath(ctx);
    const dest = typedDestination === undefined ? '' : psValueToString(typedDestination);
    if (ctx.named['tosession'] !== undefined || ctx.named['fromsession'] !== undefined) return copyThroughSession(ctx, fs, specs, dest);

    const fromNamespaces = specs.map(spec => namespaceTarget(locatedPath(ctx, spec)));
    const toNamespace = dest === '' ? null : namespaceTarget(locatedPath(ctx, dest));
    if (toNamespace !== null && fromNamespaces.every(from => from !== null)) {
      const copies = fromNamespaces.map(from => copyNamespaceItem(ctx, from!, toNamespace, ctx.named['passthru'] === true));
      return copies.length === 1 ? copies[0] : copies.flatMap(listOf);
    }
    if (toNamespace !== null || fromNamespaces.some(from => from !== null)) {
      ctx.emitError(COPY_ACROSS_PROVIDERS);
      return null;
    }

    const recurse = ctx.named['recurse'] === true;
    const container = ctx.named['container'] !== undefined
      ? ctx.named['container'] === true
      : ctx.named['recurse'] === undefined || recurse;
    const destination = fs.normalizePath(dest === '' ? '.' : dest, fs.getCwd());
    const copier = new Copier(ctx, fs, ctx.named['force'] === true);
    for (const spec of specs) {
      const found = literal ? (fs.exists(spec) ? [fs.normalizePath(spec, fs.getCwd())] : []) : expandPathSpec(fs, spec, ctx.named['force'] === true);
      if (found.length === 0) {
        missingPath(ctx, fs, spec);
        continue;
      }
      const destinationIsContainer = copier.isContainer(destination);
      for (const source of survivingGlobbing(ctx, spec, found)) {
        copier.source(source, destination, destinationIsContainer, recurse, container);
      }
    }
    return copier.output();
  }
}

function baseNameOf(path: string): string {
  const cleaned = path.replace(/[\\/]+$/, '');
  const cut = Math.max(cleaned.lastIndexOf('\\'), cleaned.lastIndexOf('/'));
  return cut === -1 ? cleaned : cleaned.slice(cut + 1);
}

export function expandPathSpec(fs: FileSystem, spec: string, force = false): string[] {
  const absolute = fs.normalizePath(spec, fs.getCwd());
  if (!hasWildcard(absolute)) return fs.exists(absolute) ? [absolute] : [];
  const parts = absolute.split('\\').filter(part => part !== '');
  const root = absolute.startsWith('\\\\') ? `\\\\${parts.shift() ?? ''}\\${parts.shift() ?? ''}\\` : `${parts.shift() ?? ''}\\`;
  return parts.reduce<string[]>((bases, part) => bases.flatMap(base => {
    if (!hasWildcard(part)) {
      const next = joinPath(base, part);
      return fs.exists(next) ? [next] : [];
    }
    if (!fs.isDirectory(base)) return [];
    const matcher = wildcardToRegex(part);
    return fs.listDir(base)
      .filter(entry => matcher.test(entry.name) && (force || !entry.attributes?.has('hidden')))
      .map(entry => joinPath(base, entry.name));
  }), [root]);
}

function survivingGlobbing(ctx: CmdletContext, spec: string, found: string[]): string[] {
  const globbed = ctx.named['literalpath'] === undefined
    && (hasWildcard(spec) || patternList(ctx.named['include']).length > 0 || patternList(ctx.named['exclude']).length > 0);
  return globbed ? found.filter(path => nameSurvivesFilters(ctx, baseNameOf(path))) : found;
}

function nameSurvivesFilters(ctx: CmdletContext, name: string): boolean {
  const filter = ctx.named['filter'] !== undefined ? psValueToString(ctx.named['filter']) : null;
  if (filter !== null && !wildcardMatches(filter, name)) return false;
  const include = patternList(ctx.named['include']);
  if (include.length > 0 && !include.some(p => wildcardMatches(p, name))) return false;
  const exclude = patternList(ctx.named['exclude']);
  if (exclude.some(p => wildcardMatches(p, name))) return false;
  return true;
}

function patternList(value: PSValue): string[] {
  if (value === undefined || value === null) return [];
  return (Array.isArray(value) ? value : [value]).map(psValueToString).filter(p => p !== '');
}

export function itemObject(
  fs: NonNullable<CmdletContext['providers']['filesystem']>, path: string,
): PSValue {
  const absolute = fs.normalizePath(path, fs.getCwd());
  const parent = parentPathOf(absolute);
  const name = baseNameOf(absolute);
  const found = parent === '' ? undefined : fs.listDir(parent)
    .find(entry => entry.name.toLowerCase() === name.toLowerCase());
  if (found !== undefined) return entryObject(parent, found, 'full');
  const isDir = fs.exists(absolute) && fs.isDirectory(absolute);
  if (parent === '') return directoryInfo(absolute, 'full');
  const record: Record<string, PSValue> = {
    Name: name,
    FullName: absolute,
    PSIsContainer: isDir,
    Extension: isDir ? '' : (name.includes('.') ? name.slice(name.lastIndexOf('.')) : ''),
    Mode: modeOf(isDir, new Set(isDir ? [] : ['archive'])),
  };
  return renderedAs(declaredAs(record, isDir ? DIRECTORY_TYPE : FILE_TYPE), () => absolute);
}

// ─── Move-Item ────────────────────────────────────────────────────────────

type FileSystem = NonNullable<CmdletContext['providers']['filesystem']>;

function missingPath(ctx: CmdletContext, fs: FileSystem, typed: string): void {
  ctx.emitFailure(itemNotFound(ctx, fs.normalizePath(typed, fs.getCwd())));
}

function insideDirectory(path: string, directory: string): boolean {
  const inner = `${path.replace(/\\+$/, '')}\\`.toLowerCase();
  return inner.startsWith(`${directory.replace(/\\+$/, '')}\\`.toLowerCase());
}

function moveItem(ctx: CmdletContext, fs: FileSystem, source: string, destination: string): PSValue {
  const from = fs.normalizePath(source, fs.getCwd());
  const container = fs.exists(destination) && fs.isDirectory(destination);
  const to = fs.normalizePath(container ? `${destination.replace(/[\\/]+$/, '')}\\${baseNameOf(from)}` : destination, fs.getCwd());
  const directory = fs.isDirectory(from);
  if (directory && insideDirectory(to, from)) {
    return providerFailure(ctx, 'Move-Item', {
      message: `Destination path cannot be a subdirectory of the source: ${from}.`,
      exceptionType: 'System.ArgumentException',
      errorId: 'MoveItemArgumentError',
      category: 'InvalidArgument',
      target: from,
    });
  }
  if (!ctx.shouldProcess(`Item: ${from} Destination: ${to}`, directory ? 'Move Directory' : 'Move File')) return null;
  if (fs.exists(to) && from.toLowerCase() !== to.toLowerCase()) {
    if (ctx.named['force'] !== true || fs.isDirectory(to)) {
      return providerFailure(ctx, 'Move-Item', {
        message: alreadyExistsText(to),
        exceptionType: 'System.IO.IOException',
        errorId: directory ? 'MoveDirectoryItemIOError' : 'MoveFileInfoItemIOError',
        category: 'WriteError',
        target: from,
      });
    }
    fs.remove(to, false);
  }
  try {
    fs.move(from, to);
  } catch (error) {
    return providerFailure(ctx, 'Move-Item', {
      message: error instanceof Error ? error.message : String(error),
      exceptionType: 'System.IO.IOException',
      errorId: 'MoveItemIOError',
      category: 'WriteError',
      target: from,
    });
  }
  return itemObject(fs, to);
}

export class MoveItemCmdlet implements ICmdlet {
  readonly name = 'move-item';
  readonly displayName = 'Move-Item';
  readonly closedParameterSet = true as const;
  readonly parameters = ['Path', 'LiteralPath', 'Destination', 'Filter', 'Include', 'Exclude', 'Force', 'PassThru', 'WhatIf', 'Confirm', 'Credential'] as const;
  readonly switchParameters = ['Force', 'PassThru'] as const;
  readonly parameterValues = { Path: 'path', LiteralPath: 'path', Destination: 'path' } as const;
  readonly aliases = ['mv', 'move', 'mi'] as const;

  execute(ctx: CmdletContext): PSValue {
    const fs = ctx.providers.filesystem;
    if (!fs) return null;
    if (nothingPiped(ctx)) return null;
    const specs = pathInputs(ctx);
    if (specs.length === 0) {
      ctx.emitError('Move-Item : Cannot process command because of one or more missing mandatory parameters: Path.');
      return null;
    }
    const literal = ctx.named['literalpath'] !== undefined;
    const destination = psValueToString(ctx.named['destination'] ?? besidePath(ctx) ?? '.');
    const sources = specs.flatMap(spec => {
      const found = literal ? (fs.exists(spec) ? [spec] : []) : expandPathSpec(fs, spec, ctx.named['force'] === true);
      if (found.length === 0) missingPath(ctx, fs, spec);
      return survivingGlobbing(ctx, spec, found);
    });
    const moved = sources.map(source => moveItem(ctx, fs, source, destination)).filter(item => item !== null);
    if (ctx.named['passthru'] !== true || moved.length === 0) return null;
    return moved.length === 1 ? moved[0] : moved;
  }
}

// ─── Rename-Item ─────────────────────────────────────────────────────────

function renameItem(ctx: CmdletContext, fs: FileSystem, typed: string, name: string): PSValue {
  const source = fs.normalizePath(typed, fs.getCwd());
  if (!fs.exists(source)) {
    missingPath(ctx, fs, typed);
    return null;
  }
  if (/[\\/:]/.test(name)) {
    return providerFailure(ctx, 'Rename-Item', {
      message: `Cannot rename the specified target, because it represents a path or device name.${argumentNameSuffix('newName')}`,
      exceptionType: 'System.ArgumentException',
      errorId: 'RenameItemArgumentError',
      category: 'InvalidArgument',
      target: source,
    });
  }
  const target = `${parentPathOf(source).replace(/\\+$/, '')}\\${name}`;
  if (!ctx.shouldProcess(`Item: ${source} Destination: ${target}`, fs.isDirectory(source) ? 'Rename Directory' : 'Rename File')) return null;
  if (fs.exists(target) && target.toLowerCase() !== source.toLowerCase()) {
    return providerFailure(ctx, 'Rename-Item', {
      message: alreadyExistsText(target),
      exceptionType: 'System.IO.IOException',
      errorId: 'RenameItemIOError',
      category: 'WriteError',
      target: source,
    });
  }
  try {
    fs.move(source, target);
  } catch (error) {
    return providerFailure(ctx, 'Rename-Item', {
      message: error instanceof Error ? error.message : String(error),
      exceptionType: 'System.IO.IOException',
      errorId: 'RenameItemIOError',
      category: 'WriteError',
      target: source,
    });
  }
  return itemObject(fs, target);
}

export class RenameItemCmdlet implements ICmdlet {
  readonly name = 'rename-item';
  readonly displayName = 'Rename-Item';
  readonly closedParameterSet = true as const;
  readonly parameters = ['Path', 'LiteralPath', 'NewName', 'Force', 'PassThru', 'WhatIf', 'Confirm', 'Credential'] as const;
  readonly switchParameters = ['Force', 'PassThru'] as const;
  readonly parameterValues = { Path: 'path', LiteralPath: 'path' } as const;
  readonly aliases = ['ren', 'rni'] as const;

  execute(ctx: CmdletContext): PSValue {
    if (nothingPiped(ctx)) return null;
    const items = pathSources(ctx);
    const newName = ctx.named['newname'] ?? ctx.positional[1];
    if (items.length === 0 || newName === undefined) {
      ctx.emitError('Rename-Item requires -Path and -NewName');
      return null;
    }
    const fs = ctx.providers.filesystem;
    const renamed = items.map(item => {
      const typed = locatedPath(ctx, pathItemOf(item));
      const name = psValueToString(isScriptBlockValue(newName) ? ctx.invokeBlock(newName, item) : newName);
      if (name === '') {
        ctx.emitError("Rename-Item : Cannot bind argument to parameter 'NewName' because it is an empty string.");
        return null;
      }
      const namespace = namespaceTarget(typed);
      if (namespace !== null) return renameNamespaceItem(ctx, namespace, name, ctx.named['force'] === true, ctx.named['passthru'] === true);
      return fs ? renameItem(ctx, fs, typed, name) : null;
    }).filter(item => item !== null);
    if (ctx.named['passthru'] !== true || renamed.length === 0) return null;
    return renamed.length === 1 ? renamed[0] : renamed;
  }
}

// ─── mkdir / md (function-style alias for `New-Item -ItemType Directory`) ─

export class MkdirCmdlet implements ICmdlet {
  readonly name = 'mkdir';
  readonly displayName = 'mkdir';
  readonly parameters = ['Path', 'Name', 'Value', 'Force', 'WhatIf'] as const;
  readonly switchParameters = ['Force'] as const;
  readonly parameterValues = { Path: 'path' } as const;
  readonly aliases = ['md'] as const;

  execute(ctx: CmdletContext): PSValue {
    return newItems(ctx, 'Directory');
  }
}

// ─── Out-File ─────────────────────────────────────────────────────────────

export class OutFileCmdlet implements ICmdlet {
  readonly name = 'out-file';
  readonly parameters = ['FilePath', 'LiteralPath', 'Encoding', 'Append', 'Force', 'NoClobber', 'Width', 'NoNewline'] as const;
  readonly switchParameters = ['Append', 'Force', 'NoClobber', 'NoNewline'] as const;
  readonly parameterValues = { FilePath: 'path', LiteralPath: 'path' } as const;
  readonly aliases = [] as const;

  execute(ctx: CmdletContext): PSValue {
    const filePath = psValueToString(ctx.named['filepath'] ?? ctx.named['literalpath'] ?? ctx.named['path'] ?? ctx.positional[0] ?? '');
    const append   = ctx.named['append'] === true;
    const input    = ctx.pipeInput ?? ctx.positional[0] ?? '';
    const lines    = ctx.runtime.displayBlocks(input);
    const content  = ctx.named['nonewline'] === true ? lines.join('') : lines.map(line => `${line}\n`).join('');
    const fs = ctx.providers.filesystem;
    if (!fs || !filePath) return null;
    return unlessDenied(ctx, 'GetContentWriterUnauthorizedAccessError', () => {
      if (append) fs.appendFile(filePath, content);
      else fs.writeFile(filePath, content);
      return null;
    });
  }
}

// ─── Get-ItemProperty / Set-ItemProperty / Remove-ItemProperty ──────────────
// Currently registry-only — the legacy executor handles the (rare) filesystem
// equivalents (file attributes), so we throw "not recognized" there to fall
// back transparently.

/**
 * Re-join positional path fragments back into a single registry path. The
 * lexer splits `HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion` into
 * two tokens at the space, so the cmdlet receives them as separate
 * positional arguments — we glue them back together with a space.
 */
function joinPathPositionals(ctx: CmdletContext): string {
  return locatedPath(ctx, ctx.named['path'] ? psValueToString(ctx.named['path']) : ctx.positional.map(psValueToString).join(' ').trim());
}

export class GetItemPropertyCmdlet implements ICmdlet {
  readonly name = 'get-itemproperty';
  readonly parameters = ['Path', 'LiteralPath', 'Name', 'Filter', 'Include', 'Exclude'] as const;
  readonly parameterValues = { Path: 'path', LiteralPath: 'path' } as const;
  readonly displayName = 'Get-ItemProperty';
  readonly aliases = ['gp'] as const;

  execute(ctx: CmdletContext): PSValue {
    if (explicitPathInputs(ctx).length > 1) return perPath(ctx, path => this.read(ctx, path));
    return this.read(ctx, joinPathPositionals(ctx));
  }

  private read(ctx: CmdletContext, path: string): PSValue {
    const name = ctx.named['name'] ? psValueToString(ctx.named['name']) : undefined;
    if (isRegistryPath(path)) {
      if (!ctx.providers.registry) requireRegistryProvider(path);
      const reg = ctx.providers.registry;
      if (reg.getItemPropertyValues) {
        const info = readableRegistryKey(ctx, path);
        if (info === null) return null;
        const values = shownRegistryValues(info);
        const notes = registryNotes(info);
        if (name) {
          const key = Object.keys(values).find(k => k.toLowerCase() === name.toLowerCase());
          if (!key) {
            ctx.emitError(`Property '${name}' does not exist at path '${path}'.`);
            return null;
          }
          return { [key]: values[key], ...notes } as Record<string, PSValue>;
        }
        return Object.keys(values).length === 0 ? null : { ...values, ...notes } as Record<string, PSValue>;
      }
      return reg.getItemProperty(path, name);
    }
    requireRegistryProvider(path); // throws "not recognized" — fallback to executor for FS attrs
    return null;
  }
}

export class GetItemPropertyValueCmdlet implements ICmdlet {
  readonly name = 'get-itempropertyvalue';
  readonly parameters = ['Path', 'LiteralPath', 'Name', 'Filter', 'Include', 'Exclude'] as const;
  readonly parameterValues = { Path: 'path', LiteralPath: 'path' } as const;
  readonly displayName = 'Get-ItemPropertyValue';
  readonly aliases = ['gpv'] as const;

  execute(ctx: CmdletContext): PSValue {
    const names = pathListOf(ctx.named['name'] ?? ctx.positional[1] ?? null);
    const reader = new GetItemPropertyCmdlet();
    const values = names.flatMap((name) => {
      const read = reader.execute({ ...ctx, positional: ctx.positional.slice(0, 1), named: { ...ctx.named, name } });
      return ([] as PSValue[]).concat(read ?? []).map((entry) => Object.values(entry as Record<string, PSValue>)[0]);
    });
    return values.length === 1 ? values[0] : values;
  }
}

const REGISTRY_VALUE_KINDS: readonly RegistryValueType[] = ['String', 'ExpandString', 'Binary', 'DWord', 'MultiString', 'QWord'];

function registryKindOf(ctx: CmdletContext, parameter: 'type' | 'propertytype'): RegistryValueType | undefined | null {
  const typed = ctx.named[parameter];
  if (typed === undefined) return undefined;
  const text = psValueToString(typed);
  if (text.toLowerCase() === 'unknown') return undefined;
  const kind = REGISTRY_VALUE_KINDS.find((name) => name.toLowerCase() === text.toLowerCase());
  if (kind !== undefined) return kind;
  ctx.emitError(`Could not bind parameter 'Type'. Could not convert "${text}" to "Microsoft.Win32.RegistryValueKind". The possible enumeration values are "String, ExpandString, Binary, DWord, MultiString, QWord, Unknown".`);
  return null;
}

export class SetItemPropertyCmdlet implements ICmdlet {
  readonly name = 'set-itemproperty';
  readonly parameters = ['Path', 'LiteralPath', 'Name', 'Value', 'Force', 'PassThru', 'Type'] as const;
  readonly switchParameters = ['Force', 'PassThru'] as const;
  readonly parameterValues = { Path: 'path', LiteralPath: 'path' } as const;
  readonly displayName = 'Set-ItemProperty';
  readonly aliases = ['sp'] as const;

  execute(ctx: CmdletContext): PSValue {
    return perPath(ctx, path => this.write(ctx, path));
  }

  private write(ctx: CmdletContext, path: string): PSValue {
    const name  = psValueToString(ctx.named['name']  ?? ctx.positional[1] ?? '');
    const raw   = ctx.named['value'] ?? ctx.positional[2];
    if (isRegistryPath(path)) {
      if (!ctx.providers.registry) requireRegistryProvider(path);
      const requested = registryKindOf(ctx, 'type');
      if (requested === null) return null;
      const { value, kind } = storedRegistryValue(raw ?? '', requested);
      return reportRegistryFailure(ctx, ctx.providers.registry.setItemProperty(path, name, value, kind));
    }
    if (hivePathMissingDrive(path)) {
      reportMissingDrive(ctx, path);
      return null;
    }
    if (ctx.named['type'] !== undefined) {
      throw parameterNotFound('Type');
    }
    requireRegistryProvider(path);
    return null;
  }
}

/**
 * `New-ItemProperty` — crée une valeur dans une clé de registre.
 *
 * C'est la commande par laquelle on *ajoute* une valeur, là où
 * `Set-ItemProperty` en modifie une : les deux écrivent, mais un script
 * d'installation (ou de persistance) utilise la première. Elle
 * n'existait pas du tout, si bien qu'une ligne
 * `New-ItemProperty ... -PropertyType String` ne posait rien et ne
 * disait rien — l'écriture disparaissait en silence.
 *
 * `-PropertyType` décide du type stocké : `DWord`/`QWord` gardent un
 * nombre, tout le reste une chaîne.
 */
export class NewItemPropertyCmdlet implements ICmdlet {
  readonly name = 'new-itemproperty';
  readonly parameters = ['Path', 'LiteralPath', 'Name', 'Value', 'PropertyType', 'Force', 'PassThru'] as const;
  readonly switchParameters = ['Force', 'PassThru'] as const;
  readonly parameterValues = { Path: 'path', LiteralPath: 'path' } as const;
  readonly displayName = 'New-ItemProperty';
  readonly aliases = [] as const;

  execute(ctx: CmdletContext): PSValue {
    return perPath(ctx, path => this.create(ctx, path));
  }

  private create(ctx: CmdletContext, path: string): PSValue {
    const name = psValueToString(ctx.named['name'] ?? ctx.positional[1] ?? '');
    const raw  = ctx.named['value'] ?? ctx.positional[2];
    const requested = registryKindOf(ctx, 'propertytype');
    if (requested === null) return null;
    const { value, kind } = storedRegistryValue(raw ?? '', requested);
    if (!path) { ctx.emitError('New-ItemProperty requires -Path'); return null; }
    if (!name) { ctx.emitError('New-ItemProperty requires -Name'); return null; }

    if (isRegistryPath(path)) {
      if (!ctx.providers.registry) requireRegistryProvider(path);
      const reg = ctx.providers.registry;
      // Sans `-Force`, PowerShell exige que la clé existe déjà ; le
      // fournisseur le dit lui-même par son message d'erreur.
      if (ctx.named['force'] !== true && Object.keys(reg.getItemPropertyValues?.(path) ?? {}).some((known) => known.toLowerCase() === name.toLowerCase())) {
        ctx.emitError('The property already exists.');
        return null;
      }
      const refusal = reg.setItemProperty(path, name, value, kind);
      if (refusal !== '') return reportRegistryFailure(ctx, refusal.replace(/^Set-ItemProperty/, 'New-ItemProperty'));
      return new GetItemPropertyCmdlet().execute({ ...ctx, positional: [], named: { path, name } });
    }
    if (hivePathMissingDrive(path)) {
      reportMissingDrive(ctx, path);
      return null;
    }
    requireRegistryProvider(path);
    return null;
  }
}

export class RemoveItemPropertyCmdlet implements ICmdlet {
  readonly name = 'remove-itemproperty';
  readonly parameters = ['Path', 'LiteralPath', 'Name', 'Force', 'Include', 'Exclude', 'Filter'] as const;
  readonly switchParameters = ['Force'] as const;
  readonly parameterValues = { Path: 'path', LiteralPath: 'path' } as const;
  readonly displayName = 'Remove-ItemProperty';
  readonly aliases = ['rp'] as const;

  execute(ctx: CmdletContext): PSValue {
    return perPath(ctx, path => this.remove(ctx, path));
  }

  private remove(ctx: CmdletContext, path: string): PSValue {
    const name = psValueToString(ctx.named['name'] ?? ctx.positional[1] ?? '');
    if (isRegistryPath(path)) {
      if (!ctx.providers.registry) requireRegistryProvider(path);
      return reportRegistryFailure(ctx, ctx.providers.registry.removeItemProperty(path, name));
    }
    if (hivePathMissingDrive(path)) {
      reportMissingDrive(ctx, path);
      return null;
    }
    requireRegistryProvider(path);
    return null;
  }
}

/**
 * `Clear-ItemProperty` — reset a registry value to its type-default (empty
 * string for REG_SZ, 0 for REG_DWORD) without removing the value itself.
 * Implemented on top of `setItemProperty` so it works against any registry
 * provider that supports writes.
 */
export class ClearItemPropertyCmdlet implements ICmdlet {
  readonly name = 'clear-itemproperty';
  readonly displayName = 'Clear-ItemProperty';
  readonly parameters = ['Path', 'LiteralPath', 'Name', 'Force', 'Include', 'Exclude', 'Filter'] as const;
  readonly switchParameters = ['Force'] as const;
  readonly parameterValues = { Path: 'path', LiteralPath: 'path' } as const;
  readonly aliases = ['clp'] as const;

  execute(ctx: CmdletContext): PSValue {
    return perPath(ctx, path => this.clear(ctx, path));
  }

  private clear(ctx: CmdletContext, path: string): PSValue {
    const name = psValueToString(ctx.named['name'] ?? ctx.positional[1] ?? '');
    if (!isRegistryPath(path)) {
      ctx.emitFailure(itemNotFound(ctx, path));
      return null;
    }
    if (!ctx.providers.registry) requireRegistryProvider(path);
    const reg = ctx.providers.registry;
    const existing = reg.getItemPropertyValues?.(path);
    const current = existing
      ? existing[Object.keys(existing).find(k => k.toLowerCase() === name.toLowerCase()) ?? '']
      : undefined;
    const cleared: string | number = typeof current === 'number' ? 0 : '';
    return reg.setItemProperty(path, name, cleared);
  }
}

// ─── Get-Item / Set-Item ────────────────────────────────────────────────────
// Read / overwrite a filesystem entry. Registry paths fall through to the
// existing item-property cmdlets.

export class GetItemCmdlet implements ICmdlet {
  readonly name = 'get-item';
  readonly parameters = ['Path', 'LiteralPath', 'Filter', 'Include', 'Exclude', 'Force', 'Stream'] as const;
  readonly switchParameters = ['Force'] as const;
  readonly parameterValues = { Path: 'path', LiteralPath: 'path' } as const;
  readonly aliases = ['gi'] as const;

  execute(ctx: CmdletContext): PSValue {
    const typed = pathInputs(ctx);
    if (typed.length === 0) { ctx.emitError('Get-Item requires -Path'); return null; }
    const found = typed.flatMap(path => listOf(this.fetch(ctx, locatedPath(ctx, path))));
    return found.length === 0 ? null : found.length === 1 ? found[0] : found;
  }

  private fetch(ctx: CmdletContext, path: string): PSValue {
    if (!path) { ctx.emitError('Get-Item requires -Path'); return null; }
    if (isRegistryPath(path)) {
      if (!ctx.providers.registry) requireRegistryProvider(path);
      return registryKeyAt(ctx, path);
    }
    if (isWsmanPath(path)) return getWsmanItem(ctx, path);
    if (isCertificatePath(path)) {
      const entries = listOf(certificateObjects(ctx, path));
      return entries.length === 0 ? null : entries.length === 1 ? entries[0] : entries;
    }
    const namespace = namespaceTarget(path);
    if (namespace !== null) {
      const entries = listNamespace(ctx, namespace) as PSValue[];
      return entries.length === 0 ? null : entries.length === 1 ? entries[0] : entries;
    }
    const fs = ctx.providers.filesystem;
    if (!fs) return null;
    const absolute = fs.normalizePath(path, fs.getCwd());
    const found = ctx.named['literalpath'] === undefined && hasWildcard(path)
      ? expandPathSpec(fs, absolute, ctx.named['force'] === true)
      : fs.exists(absolute) ? [absolute] : [];
    if (found.length === 0) {
      ctx.emitFailure(itemNotFound(ctx, absolute));
      return null;
    }
    const items = survivingGlobbing(ctx, path, found).map(item => itemObject(fs, item));
    return items.length === 0 ? null : items.length === 1 ? items[0] : items;
  }
}

export class SetItemCmdlet implements ICmdlet {
  readonly name = 'set-item';
  readonly parameters = ['Path', 'LiteralPath', 'Value', 'Force', 'PassThru', 'Type', 'Concatenate', 'WhatIf'] as const;
  readonly switchParameters = ['Force', 'PassThru', 'Concatenate'] as const;
  readonly parameterValues = { Path: 'path', LiteralPath: 'path' } as const;
  readonly aliases = [] as const;

  execute(ctx: CmdletContext): PSValue {
    return perPath(ctx, path => this.assign(ctx, path));
  }

  private assign(ctx: CmdletContext, path: string): PSValue {
    const value = psValueToString(ctx.named['value'] ?? ctx.positional[1] ?? '');
    if (!path) { ctx.emitError('Set-Item requires -Path'); return null; }
    if (isWsmanPath(path)) return setWsmanItem(ctx, path, ctx.named['value'] ?? ctx.positional[1] ?? '');
    const namespace = namespaceTarget(path);
    if (namespace !== null) return setNamespaceItem(ctx, namespace, ctx.named['value'] ?? ctx.positional[1] ?? null, ctx.named['passthru'] === true);
    if (isRegistryPath(path)) {
      // Defer to legacy executor (which has rich registry-Set-Item behaviour).
      throw new PSRuntimeError(commandNotFoundMessage('Set-Item on registry paths'));
    }
    const fs = ctx.providers.filesystem;
    if (!fs) return null;
    fs.writeFile(path, value);
    return null;
  }
}

// ─── Get-Acl / Set-Acl ──────────────────────────────────────────────────────

function stripAdPathPrefix(path: string): string {
  return path.replace(/^ad:\\?/i, '').replace(/^\\+/, '');
}

function isTruthyPSValue(v: PSValue): boolean {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'string') return v.toLowerCase() !== 'false' && v !== '';
  return Boolean(v);
}

function fileSystemRightsText(permissions: readonly string[], generic: boolean): string {
  const token = rightsToken(permissions);
  if (generic && token === 'M') return '-536805376';
  return FILE_SYSTEM_RIGHTS_TEXT[token] ?? permissions.join(', ');
}

const FILE_SYSTEM_RIGHTS_TEXT: Readonly<Record<string, string>> = {
  F: 'FullControl', M: 'Modify, Synchronize', RX: 'ReadAndExecute, Synchronize', R: 'Read, Synchronize',
  W: 'Write, Synchronize', 'R,W': 'Write, Read, Synchronize', D: 'Delete', AD: 'AppendData',
};

function fileSystemRightsOf(text: string): string[] {
  if (text.trim() === '-536805376') return ['Modify', 'Read', 'Write', 'Execute', 'Delete'];
  return text.split(',').map(part => part.trim()).filter(part => part !== '' && part.toLowerCase() !== 'synchronize');
}

function inheritanceFlagsText(inherit: readonly string[]): string {
  const flags = [...(inherit.includes('CI') ? ['ContainerInherit'] : []), ...(inherit.includes('OI') ? ['ObjectInherit'] : [])];
  return flags.length === 0 ? 'None' : flags.join(', ');
}

function propagationFlagsText(inherit: readonly string[]): string {
  const flags = [...(inherit.includes('NP') ? ['NoPropagateInherit'] : []), ...(inherit.includes('IO') ? ['InheritOnly'] : [])];
  return flags.length === 0 ? 'None' : flags.join(', ');
}

function inheritFlagsOf(inheritance: string, propagation: string): AceInheritFlag[] {
  const has = (text: string, word: string): boolean => text.toLowerCase().includes(word.toLowerCase());
  return [
    ...(has(inheritance, 'ObjectInherit') ? ['OI' as const] : []), ...(has(inheritance, 'ContainerInherit') ? ['CI' as const] : []),
    ...(has(propagation, 'InheritOnly') ? ['IO' as const] : []), ...(has(propagation, 'NoPropagateInherit') ? ['NP' as const] : []),
  ];
}

export class GetAclCmdlet implements ICmdlet {
  readonly name = 'get-acl';
  readonly parameters = ['Path', 'LiteralPath', 'InputObject', 'Audit', 'Filter', 'Include', 'Exclude'] as const;
  readonly parameterValues = { Path: 'path', LiteralPath: 'path' } as const;
  readonly aliases = [] as const;

  execute(ctx: CmdletContext): PSValue {
    return perPath(ctx, path => this.aclOf(ctx, path));
  }

  private registryAclOf(ctx: CmdletContext, path: string): PSValue {
    const info = readableRegistryKey(ctx, path);
    const security = info === null ? null : ctx.providers.registry?.securityOf(path) ?? null;
    if (info === null || security === null) return null;
    const header = { path: psValueToString(registryNotes(info).PSPath), owner: security.owner, group: security.owner, isProtected: security.isProtected };
    return accessControlObject(header, shownRegistryRules(security) as PSValue[], [], {
      type: REGISTRY_SECURITY_TYPE, rights: 'RegistryRights',
      sddl: ({ access, isProtected }) => ctx.providers.registry?.sddlOf?.({ owner: header.owner, isProtected, rules: registryRulesFrom(access) }, header.group) ?? '',
    });
  }

  private directoryAclOf(ctx: CmdletContext, path: string): PSValue {
    const { ad } = ctx.providers;
    if (!ad) { ctx.emitFailure(driveNotFound('AD')); return null; }
    return throughDirectory(ctx, 'Get-Acl', () => {
      const dn = stripAdPathPrefix(path);
      const rules = ad.getAcl(dn);
      const header = ad.describeSecurity(dn);
      if (rules === null || header === null) { ctx.emitFailure(itemNotFound(ctx, path)); return null; }
      const accessArr: PSValue[] = rules.map(r => ({
        IdentityReference: r.identitySam,
        ActiveDirectoryRights: r.rights,
        AccessControlType: r.accessControlType,
        ObjectType: objectTypeGuid(r.objectType) || AD_NULL_GUID,
        InheritanceType: r.inheritanceType,
        InheritedObjectType: objectTypeGuid(r.inheritedObjectType) || AD_NULL_GUID,
        IsInherited: false,
      } as unknown as PSValue));
      const result: Record<string, PSValue> = {
        Path: path,
        Owner: header.owner,
        AreAccessRulesProtected: header.isProtected,
        Access: accessArr as PSValue,
        SetOwner: ((owner: PSValue) => { result.Owner = accountText(owner); return null; }) as unknown as PSValue,
        AddAccessRule: ((ace: PSValue) => { accessArr.push(ace); return null; }) as unknown as PSValue,
      };
      return result;
    });
  }

  private aclOf(ctx: CmdletContext, path: string): PSValue {
    if (/^ad:/i.test(path)) return this.directoryAclOf(ctx, path);
    if (isRegistryPath(path)) return this.registryAclOf(ctx, path);
    const fs = ctx.providers.filesystem;
    if (!fs || !path) { ctx.emitError("Get-Acl : Cannot bind argument to parameter 'Path' because it is an empty string."); return null; }
    if (!fs.exists(path)) { missingPath(ctx, fs, path); return null; }
    if (fs.mayReadPermissions?.(path) === false) { ctx.emitError(`Get-Acl: ${UNAUTHORIZED_OPERATION}`); return null; }
    const acl = fs.getAcl(path);
    if (!acl) {
      ctx.emitError(`Get-Acl : Cannot retrieve ACL for '${path}'.`);
      return null;
    }
    const accessArr: PSValue[] = acl.acl.map(a => ({
      FileSystemRights:  fileSystemRightsText(a.permissions, a.generic === true),
      AccessControlType: a.type === 'allow' ? 'Allow' : 'Deny',
      IdentityReference: a.principal,
      IsInherited:       a.inherited === true,
      InheritanceFlags:  inheritanceFlagsText(a.inherit ?? []),
      PropagationFlags:  propagationFlagsText(a.inherit ?? []),
    } as unknown as PSValue));
    // La SACL — la liste d'audit — est rendue même sans `-Audit` : sur
    // un vrai Windows le commutateur commande la *lecture* du
    // descripteur, pas la présence de la propriété, et un objet non
    // audité rend simplement une liste vide.
    const auditArr: PSValue[] = (fs.getAudit?.(path) ?? []).map(a => ({
      FileSystemRights:  a.permissions.join(', '),
      AuditFlags:        a.flags.map(f => f === 'success' ? 'Success' : 'Failure').join(', '),
      IdentityReference: a.principal,
      IsInherited:       a.inherited === true,
      InheritanceFlags:  inheritanceFlagsText(a.inherit ?? []),
      PropagationFlags:  propagationFlagsText(a.inherit ?? []),
    } as unknown as PSValue));
    const header = {
      path: `${FILESYSTEM_QUALIFIER}${fs.normalizePath(path, fs.getCwd())}`, owner: acl.owner, group: 'BUILTIN\\Administrators', isProtected: acl.protected === true,
    };
    return accessControlObject(header, accessArr, auditArr, {
      type: fs.isDirectory(path) ? DIRECTORY_SECURITY_TYPE : FILE_SECURITY_TYPE, rights: 'FileSystemRights',
      sddl: ({ access, audit, isProtected }) => fs.sddlOf?.({
        owner: header.owner, group: header.group, isProtected, access: access.map(fileAccessRule), audit: audit.map(fileAuditRule),
      }) ?? '',
    });
  }
}

function accountText(account: PSValue): string {
  const value = typeof account === 'object' && account !== null && !Array.isArray(account) ? (account as Record<string, PSValue>).Value : undefined;
  return psValueToString(value ?? account);
}

interface AccessControlKind {
  readonly type: string;
  readonly rights: 'FileSystemRights' | 'RegistryRights';
  readonly sddl: (shown: { access: Record<string, PSValue>[]; audit: Record<string, PSValue>[]; isProtected: boolean }) => string;
}

function fileAccessRule(rule: Record<string, PSValue>): FileAccessRule {
  return {
    principal: psValueToString(rule['IdentityReference'] ?? ''),
    type: psValueToString(rule['AccessControlType'] ?? 'Allow') === 'Deny' ? 'deny' : 'allow',
    permissions: fileSystemRightsOf(psValueToString(rule['FileSystemRights'] ?? '')),
    inherit: inheritFlagsOf(psValueToString(rule['InheritanceFlags'] ?? 'None'), psValueToString(rule['PropagationFlags'] ?? 'None')),
    inherited: rule['IsInherited'] === true,
  };
}

function fileAuditRule(rule: Record<string, PSValue>): AuditRule {
  const flags = psValueToString(rule['AuditFlags'] ?? '');
  const { principal, permissions, inherit, inherited } = fileAccessRule(rule);
  return {
    principal, permissions, inherit, inherited,
    flags: [...(/success/i.test(flags) ? ['success' as const] : []), ...(/failure/i.test(flags) ? ['failure' as const] : [])],
  };
}

function rulesText(rules: readonly PSValue[], decision: 'AccessControlType' | 'AuditFlags', rights: AccessControlKind['rights']): string {
  return rules.map((rule) => {
    const record = rule as Record<string, PSValue>;
    return `${psValueToString(record.IdentityReference)} ${psValueToString(record[decision])}  ${psValueToString(record[rights])}`;
  }).join('\n');
}

interface AccessControlHeader { readonly path: string; readonly owner: string; readonly group: string; readonly isProtected: boolean }

function accessControlObject(header: AccessControlHeader, accessArr: PSValue[], auditArr: PSValue[], kind: AccessControlKind): PSValue {
    const result: Record<string, PSValue> = {
      Path:  header.path,
      Owner: header.owner,
      Group: header.group,
      Access: accessArr as PSValue,
      Audit: auditArr as PSValue,
      AddAuditRule: ((rule: PSValue) => { auditArr.push(rule); return null; }) as unknown as PSValue,
      RemoveAuditRule: ((rule: PSValue) => {
        const rec = rule as unknown as Record<string, PSValue>;
        const identity = psValueToString(rec['IdentityReference'] ?? '');
        const idx = auditArr.findIndex(a => psValueToString(
          (a as unknown as Record<string, PSValue>)['IdentityReference'] ?? '') === identity);
        if (idx >= 0) auditArr.splice(idx, 1);
        return null;
      }) as unknown as PSValue,
      AreAccessRulesProtected: header.isProtected,
      AddAccessRule: ((rule: PSValue) => { accessArr.push(rule); return null; }) as unknown as PSValue,
      RemoveAccessRule: ((rule: PSValue) => {
        const identity = psValueToString((rule as unknown as Record<string, PSValue>)['IdentityReference'] ?? '').toLowerCase();
        const before = accessArr.length;
        for (let i = accessArr.length - 1; i >= 0; i--) {
          const existing = accessArr[i] as unknown as Record<string, PSValue>;
          if (existing['IsInherited'] !== true && psValueToString(existing['IdentityReference'] ?? '').toLowerCase().endsWith(identity)) accessArr.splice(i, 1);
        }
        return accessArr.length !== before;
      }) as unknown as PSValue,
      // Real .NET FileSystemSecurity.SetAccessRule replaces any existing
      // rule(s) for the same identity + access type instead of appending
      // a duplicate, unlike AddAccessRule.
      SetAccessRule: ((rule: PSValue) => {
        const rec = rule as unknown as Record<string, PSValue>;
        const identity = psValueToString(rec['IdentityReference'] ?? '');
        const type = psValueToString(rec['AccessControlType'] ?? 'Allow');
        const idx = accessArr.findIndex(a => {
          const ar = a as unknown as Record<string, PSValue>;
          return psValueToString(ar['IdentityReference'] ?? '') === identity
            && psValueToString(ar['AccessControlType'] ?? 'Allow') === type;
        });
        if (idx >= 0) accessArr[idx] = rule; else accessArr.push(rule);
        return null;
      }) as unknown as PSValue,
      SetAccessRuleProtection: ((isProtected: PSValue, preserveInheritance: PSValue) => {
        result['AreAccessRulesProtected'] = isTruthyPSValue(isProtected);
        if (isTruthyPSValue(isProtected)) {
          for (let i = accessArr.length - 1; i >= 0; i--) {
            const rule = accessArr[i] as unknown as Record<string, PSValue>;
            if (rule['IsInherited'] !== true) continue;
            if (isTruthyPSValue(preserveInheritance ?? false)) accessArr[i] = { ...rule, IsInherited: false } as unknown as PSValue;
            else accessArr.splice(i, 1);
          }
        }
        return null;
      }) as unknown as PSValue,
    };
    const computed = (get: () => PSValue): PropertyDescriptor => ({ get, enumerable: true, configurable: true });
    Object.defineProperties(result, {
      AccessToString: computed(() => rulesText(accessArr, 'AccessControlType', kind.rights)),
      AuditToString: computed(() => rulesText(auditArr, 'AuditFlags', kind.rights)),
      Sddl: computed(() => kind.sddl({
        access: accessArr as Record<string, PSValue>[], audit: auditArr as Record<string, PSValue>[],
        isProtected: isTruthyPSValue(result['AreAccessRulesProtected']),
      })),
    });
    for (const rule of accessArr) declaredAs(rule as Record<string, PSValue>, ACCESS_RULE_TYPES[kind.rights]);
    return declaredAs(result, kind.type);
}

const ACCESS_RULE_TYPES: Readonly<Record<AccessControlKind['rights'], string>> = {
  FileSystemRights: 'System.Security.AccessControl.FileSystemAccessRule', RegistryRights: 'System.Security.AccessControl.RegistryAccessRule',
};

export class SetAclCmdlet implements ICmdlet {
  private applyToRegistry(ctx: CmdletContext, path: string): null {
    const registry = ctx.providers.registry;
    const aclObj = ctx.named['aclobject'] ?? ctx.positional[1];
    if (registry === undefined || readableRegistryKey(ctx, path) === null) return null;
    if (typeof aclObj !== 'object' || aclObj === null || Array.isArray(aclObj)) {
      ctx.emitError("Set-Acl : Cannot process argument because the value of argument 'AclObject' is not valid.");
      return null;
    }
    const record = aclObj as Record<string, PSValue>;
    const shown = Array.isArray(record['Access']) ? record['Access'] as unknown as Record<string, PSValue>[] : [];
    return reportRegistryFailure(ctx, registry.secure(path, { isProtected: isTruthyPSValue(record['AreAccessRulesProtected'] ?? false), rules: registryRulesFrom(shown) }));
  }

  readonly name = 'set-acl';
  readonly parameters = ['Path', 'LiteralPath', 'AclObject', 'InputObject', 'Passthru'] as const;
  readonly parameterValues = { Path: 'path', LiteralPath: 'path' } as const;
  readonly aliases = [] as const;

  execute(ctx: CmdletContext): PSValue {
    return perPath(ctx, path => this.apply(ctx, path));
  }

  private applyToDirectory(ctx: CmdletContext, path: string): PSValue {
    const { ad } = ctx.providers;
    if (!ad) { ctx.emitFailure(driveNotFound('AD')); return null; }
    return throughDirectory(ctx, 'Set-Acl', () => {
      const aclObj = ctx.named['aclobject'] ?? ctx.positional[1];
      if (typeof aclObj !== 'object' || aclObj === null || Array.isArray(aclObj)) {
        ctx.emitError("Set-Acl : Cannot process argument because the value of argument 'AclObject' is not valid.");
        return null;
      }
      const access = (aclObj as Record<string, PSValue>)['Access'];
      const accessArr = Array.isArray(access) ? access : [];
      const rules = accessArr.map(a => {
        const rec = a as unknown as Record<string, PSValue>;
        return {
          identitySam: psValueToString(rec['IdentityReference'] ?? ''),
          rights: psValueToString(rec['ActiveDirectoryRights'] ?? ''),
          accessControlType: psValueToString(rec['AccessControlType'] ?? 'Allow') === 'Deny' ? 'Deny' as const : 'Allow' as const,
          objectType: psValueToString(rec['ObjectType'] ?? AD_NULL_GUID),
          inheritanceType: psValueToString(rec['InheritanceType'] ?? 'None'),
          inheritedObjectType: psValueToString(rec['InheritedObjectType'] ?? AD_NULL_GUID),
        };
      });
      const dn = stripAdPathPrefix(path);
      const owner = accountText((aclObj as Record<string, PSValue>)['Owner'] ?? '');
      const res = ad.setAcl(dn, rules, owner === '' ? undefined : owner);
      if (!res.ok) ctx.emitError(`Set-Acl : ${res.message}`);
      return null;
    });
  }

  private apply(ctx: CmdletContext, path: string): PSValue {
    if (/^ad:/i.test(path)) return this.applyToDirectory(ctx, path);
    if (isRegistryPath(path)) return this.applyToRegistry(ctx, path);
    const fs = ctx.providers.filesystem;
    if (!fs) { ctx.emitFailure(driveNotFound('C')); return null; }
    if (!path) { ctx.emitError("Set-Acl : Cannot bind argument to parameter 'Path' because it is an empty string."); return null; }
    if (!fs.exists(path)) { missingPath(ctx, fs, path); return null; }
    const aclObj = ctx.named['aclobject'] ?? ctx.positional[1];
    if (typeof aclObj !== 'object' || aclObj === null || Array.isArray(aclObj)) {
      ctx.emitError("Set-Acl : Cannot process argument because the value of argument 'AclObject' is not valid.");
      return null;
    }
    if (fs.mayChangePermissions?.(path) === false) { ctx.emitError(`Set-Acl: ${UNAUTHORIZED_OPERATION}`); return null; }
    const rec = aclObj as Record<string, PSValue>;
    if (rec['AreAccessRulesProtected'] !== undefined) {
      fs.setAclProtected(path, isTruthyPSValue(rec['AreAccessRulesProtected']));
    }
    const access = rec['Access'];
    if (Array.isArray(access)) {
      const explicit = access.map(a => a as unknown as Record<string, PSValue>)
        .filter(rule => rule['IsInherited'] !== true && psValueToString(rule['IdentityReference'] ?? '') !== '')
        .map(fileAccessRule);
      if (fs.replaceAcl) fs.replaceAcl(path, explicit);
      else for (const ace of explicit) fs.addAce(path, ace);
    }
    // La SACL est remplacée en bloc, pas fusionnée : `Set-Acl` applique
    // un descripteur, il ne l'ajoute pas au précédent.
    const audit = rec['Audit'];
    if (Array.isArray(audit) && fs.setAudit) {
      fs.setAudit(path, audit.filter(a => (a as unknown as Record<string, PSValue>)['IsInherited'] !== true).map(a => {
        const r = a as unknown as Record<string, PSValue>;
        const flagsRaw = psValueToString(r['AuditFlags'] ?? 'Success').toLowerCase();
        const flags: Array<'success' | 'failure'> = [];
        if (flagsRaw.includes('success')) flags.push('success');
        if (flagsRaw.includes('failure')) flags.push('failure');
        return {
          principal: psValueToString(r['IdentityReference'] ?? ''),
          flags: flags.length ? flags : ['success' as const],
          permissions: psValueToString(r['FileSystemRights'] ?? '')
            .split(',').map(x => x.trim()).filter(Boolean),
          inherit: inheritFlagsOf(psValueToString(r['InheritanceFlags'] ?? 'None'), psValueToString(r['PropagationFlags'] ?? 'None')),
        };
      }).filter(r => r.principal));
    }
    return null;
  }
}

const FILE_HASH_ALGORITHMS: ReadonlySet<string> = new Set(['MD5', 'SHA1', 'SHA256', 'SHA384', 'SHA512']);

export class GetFileHashCmdlet implements ICmdlet {
  readonly name = 'get-filehash';
  readonly displayName = 'Get-FileHash';
  readonly parameters = ['Path', 'LiteralPath', 'Algorithm'] as const;
  readonly parameterValues = { Path: 'path', LiteralPath: 'path' } as const;
  readonly aliases = [] as const;

  execute(ctx: CmdletContext): PSValue {
    return perPath(ctx, path => this.hash(ctx, path));
  }

  private hash(ctx: CmdletContext, path: string): PSValue {
    if (!path) { ctx.emitError("Get-FileHash : Cannot bind argument to parameter 'Path' because it is an empty string."); return null; }
    const algorithm = psValueToString(ctx.named['algorithm'] ?? 'SHA256').toUpperCase();
    const digest = FILE_HASH_ALGORITHMS.has(algorithm) ? fileDigestName(algorithm) : null;
    if (digest === null) {
      ctx.emitError(`Get-FileHash : Cannot validate argument on parameter 'Algorithm'. The argument "${algorithm}" does not belong to the set "MD5,SHA1,SHA256,SHA384,SHA512".`);
      return null;
    }
    const fs = ctx.providers.filesystem;
    if (!fs) { ctx.emitError(commandNotFoundMessage('Get-FileHash')); return null; }
    const absolute = fs.normalizePath(path, fs.getCwd());
    if (!fs.exists(path)) {
      missingPath(ctx, fs, path);
      return null;
    }
    let content: string;
    try { content = fs.readFile(path); }
    catch { missingPath(ctx, fs, path); return null; }
    return {
      Algorithm: algorithm,
      Hash: fileDigestHex(digest, content).toUpperCase(),
      Path: absolute,
    } as Record<string, PSValue>;
  }
}

// ─── Get-AuthenticodeSignature ────────────────────────────────────────────

const TRUSTED_SIGNED_ROOTS = [
  'c:\\windows\\', 'c:\\program files\\', 'c:\\program files (x86)\\',
];

export class GetAuthenticodeSignatureCmdlet implements ICmdlet {
  readonly name = 'get-authenticodesignature';
  readonly displayName = 'Get-AuthenticodeSignature';
  readonly parameters = ['FilePath', 'LiteralPath'] as const;
  readonly parameterValues = { FilePath: 'path', LiteralPath: 'path' } as const;
  readonly aliases = [] as const;

  execute(ctx: CmdletContext): PSValue {
    const path = psValueToString(ctx.named['filepath'] ?? ctx.named['literalpath'] ?? ctx.positional[0] ?? '');
    if (!path) { ctx.emitError("Get-AuthenticodeSignature : Cannot bind argument to parameter 'FilePath' because it is an empty string."); return null; }
    const fs = ctx.providers.filesystem;
    if (!fs) { ctx.emitError(commandNotFoundMessage('Get-AuthenticodeSignature')); return null; }
    if (!fs.exists(path)) {
      missingPath(ctx, fs, path);
      return null;
    }
    const lower = path.toLowerCase();
    const trusted = TRUSTED_SIGNED_ROOTS.some(root => lower.startsWith(root));
    return {
      Path: path,
      Status: trusted ? 'Valid' : 'NotSigned',
      StatusMessage: trusted
        ? 'Signature verified.'
        : 'The file is not digitally signed. The publisher could not be verified.',
      SignerCertificate: trusted ? { Subject: 'CN=Microsoft Windows, O=Microsoft Corporation', Thumbprint: 'A1B2C3D4E5F6A1B2C3D4E5F6A1B2C3D4E5F6A1B2' } : null,
    } as Record<string, PSValue>;
  }
}
