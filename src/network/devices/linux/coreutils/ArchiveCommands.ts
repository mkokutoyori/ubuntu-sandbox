/**
 * ArchiveCommands — real `tar` / `gzip` / `gunzip` / `zcat` / `zip` /
 * `unzip` semantics over the VFS (GAP §8.4: the previous handlers were
 * pure no-ops — `tar -x` restored nothing and `gunzip` REPLACED the
 * data with a placeholder).
 *
 * Archives are stored as structured envelopes (a magic first line +
 * JSON body) so extraction restores the exact member contents, modes
 * and — when extracting as root — owners. The envelope is the
 * simulator's "binary" format: `file` recognises it, `cat` shows
 * gibberish-ish JSON, and round-trips are lossless, which is what lab
 * scripts (backup/restore, deploy) actually depend on.
 *
 * Realism contract per command: GNU/Info-ZIP error texts, exit codes,
 * option grammar (including tar's old bundled style `tar czf a.tgz x`),
 * leading-`/` stripping, split listings, `-k/-d/-r/-l/-d dir/-C dir`.
 * SRP: pure functions over a narrow filesystem seam — no executor
 * dependency, testable in isolation.
 */
import { simulationNowMs } from '@/network/core/SystemClock';
import { bytesToFileText, fileTextByteLength, fileTextToBytes } from '@/crypto/encoding';
import { gzipCompress, gzipDecompressTolerant, isGzip } from '@/network/rsyslog/Zlib';

import type { DirEntry, INode } from '../VirtualFileSystem';
import type { VfsPath } from '../VfsPath';
import { UNRESTRICTED_ACCESS, type ArchiveAccess } from './ArchiveAccess';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';

/** Narrow filesystem seam (DIP — the executor injects its VFS). */
export interface ArchiveFs {
  normalizePath(path: string, cwd?: string): string;
  readFile(path: string): string | null;
  writeFile(path: string, content: string, uid: number, gid: number,
    umask: number, append?: boolean): boolean;
  deleteFile(path: string): boolean;
  exists(path: string): boolean;
  listDirectory(path: string): DirEntry[] | null;
  resolveInode(path: string, followSymlinks?: boolean): INode | null;
  mkdirp(path: string, permissions: number, uid: number, gid: number): boolean;
  chmod(path: string, mode: number): boolean;
  chown(path: string, uid: number, gid?: number): boolean;
  createSymlink(path: string, target: string, uid: number, gid: number, permissions?: number): boolean;
  linkTarget(inode: INode): string;
  setTimes(path: string, times: { atime?: number; mtime?: number }): boolean;
  rmdir(path: string): boolean;
  absenceOf(path: string): string;
  lstat(path: string): INode | null;
  path(path: string, cwd?: string): VfsPath;
}

export interface ArchiveCtx {
  fs: ArchiveFs;
  cwd: string;
  uid: number;
  gid: number;
  umask: number;
  stdin?: string;
  userName?: (uid: number) => string;
  groupName?: (gid: number) => string;
  access?: ArchiveAccess;
}

export interface CmdResult { output: string; exitCode: number; stderr?: string; interleaved?: string }

// ── Envelope format ─────────────────────────────────────────────────

export const TAR_MAGIC = '!<simtar>';
const ZIP_MAGIC = '!<simzip>';
const GZIP_ENVELOPE_BYTES = 18;

export interface ArchiveMember {
  /** Stored path (always relative — leading `/` stripped like GNU tar). */
  path: string;
  type: 'file' | 'dir' | 'symlink';
  link?: string;
  mode: number;
  uid: number;
  gid: number;
  mtime: number;
  content?: string;
}

interface GzipBody {
  /** Original file name (for `gzip -l` / `file` / `gunzip -N`). */
  name: string;
  mtime: number;
  payload: string;
  truncated?: boolean;
}

export function packMembers(magic: string, members: ArchiveMember[]): string {
  return `${magic}\n${JSON.stringify({ v: 1, members })}`;
}

export function unpackMembers(magic: string, raw: string): ArchiveMember[] | null {
  if (!raw.startsWith(`${magic}\n`)) return null;
  try {
    const body = JSON.parse(raw.slice(magic.length + 1)) as
      { v?: number; members?: ArchiveMember[] };
    return Array.isArray(body.members) ? body.members : null;
  } catch { return null; }
}

export function gzipText(payload: string, name: string, mtimeMs: number): string {
  return packGzip({ name, mtime: mtimeMs, payload });
}

export function gunzipText(raw: string): string | null {
  return unpackGzip(raw)?.payload ?? null;
}

const GZIP_DEFAULT_LEVEL = 6;

export function packGzip(body: GzipBody): string {
  return bytesToFileText(gzipCompress(fileTextToBytes(body.payload), GZIP_DEFAULT_LEVEL, body.name === '' ? null : { name: body.name, mtimeMs: body.mtime }));
}

function gzipHeaderName(bytes: Uint8Array): string {
  const flags = bytes[3];
  let at = 10;
  if (flags & 0x04) at += 2 + (bytes[at] | (bytes[at + 1] << 8));
  if (!(flags & 0x08)) return '';
  let end = at;
  while (end < bytes.length && bytes[end] !== 0) end++;
  return new TextDecoder().decode(bytes.subarray(at, end));
}

const GZIP_MAGIC = bytesToFileText(Uint8Array.of(0x1f, 0x8b));

export function gzipBytesOf(raw: string): Uint8Array | null {
  return raw.startsWith(GZIP_MAGIC) ? fileTextToBytes(raw) : null;
}

function unpackRealGzip(raw: string): GzipBody | null {
  const bytes = gzipBytesOf(raw);
  if (bytes === null || !isGzip(bytes)) return null;
  try {
    const mtime = (bytes[4] | (bytes[5] << 8) | (bytes[6] << 16) | (bytes[7] << 24)) >>> 0;
    const decoded = gzipDecompressTolerant(bytes);
    return { name: gzipHeaderName(bytes), mtime: mtime * 1000, payload: bytesToFileText(decoded.output), truncated: !decoded.complete };
  } catch { return null; }
}

export function unpackGzip(raw: string): GzipBody | null {
  return unpackRealGzip(raw);
}

/** What `file` should say about a content blob (archive awareness). */
export function describeArchiveContent(raw: string): string | null {
  const gz = unpackGzip(raw);
  if (gz) {
    const name = gz.name === '' ? '' : `, was "${gz.name}"`;
    const date = gz.mtime === 0 ? '' : `, last modified: ${new Date(gz.mtime).toUTCString()}`;
    return `gzip compressed data${name}${date}, from Unix`;
  }
  if (raw.startsWith(`${TAR_MAGIC}\n`)) return 'POSIX tar archive (GNU)';
  if (raw.startsWith(`${ZIP_MAGIC}\n`)) {
    return 'Zip archive data, at least v2.0 to extract';
  }
  return null;
}

// ── Shared walking helpers ──────────────────────────────────────────

export const basename = (p: string): string => p.split('/').filter(Boolean).pop() ?? p;

/**
 * Collect one operand (file or directory, recursively) into members.
 * Returns false when the operand cannot be stat'ed.
 */
function collect(ctx: ArchiveCtx, baseDir: string, operand: string,
  members: ArchiveMember[], recurseDirs: boolean, unreadable: Set<string>): boolean {
  const access = ctx.access ?? UNRESTRICTED_ACCESS;
  const abs = ctx.fs.normalizePath(operand, baseDir);
  const node = ctx.fs.resolveInode(abs);
  if (!node || access.stat(abs) !== null) return false;
  // GNU tar stores relative names: strip any leading slashes.
  const storedRoot = operand.replace(/^\/+/, '') || basename(abs);
  const walk = (nodePath: string, stored: string, n: INode): void => {
    if (n.type === 'directory') {
      members.push({
        path: `${stored}/`, type: 'dir',
        mode: n.permissions & 0o7777, uid: n.uid, gid: n.gid, mtime: n.mtime,
      });
      if (!recurseDirs || access.read(nodePath) !== null) return;
      for (const child of ctx.fs.listDirectory(nodePath) ?? []) {
        if (child.name === '.' || child.name === '..') continue;
        walk(`${nodePath}/${child.name}`, `${stored}/${child.name}`, child.inode);
      }
    } else {
      if (access.read(nodePath) !== null) unreadable.add(stored);
      members.push({
        path: stored, type: 'file',
        mode: n.permissions & 0o7777, uid: n.uid, gid: n.gid, mtime: n.mtime,
        content: unreadable.has(stored) ? '' : ctx.fs.readFile(nodePath) ?? '',
      });
    }
  };
  walk(abs, storedRoot.replace(/\/+$/, ''), node);
  return true;
}

function restore(ctx: ArchiveCtx, destDir: string,
  members: ArchiveMember[]): { lines: string[]; exitCode: number } {
  const access = ctx.access ?? UNRESTRICTED_ACCESS;
  const lines: string[] = [];
  let exitCode = 0;
  const shown = (path: string): string => path.replace(`${ctx.cwd.replace(/\/$/, '')}/`, '');
  for (const m of members) {
    const target = ctx.fs.normalizePath(m.path.replace(/\/+$/, ''), destDir);
    const parent = target.slice(0, target.lastIndexOf('/')) || '/';
    const missing = m.type === 'dir' ? target : parent;
    if (!ctx.fs.exists(missing)) {
      const refused = access.create(firstMissing(ctx, missing));
      if (refused !== null && refused !== 'No such file or directory') {
        lines.push(`checkdir error:  cannot create ${shown(missing)}`, `                 ${refused}`, `                 unable to process ${m.path}.`);
        exitCode = Math.max(exitCode, 2);
        continue;
      }
    }
    if (m.type === 'dir') {
      lines.push(`   creating: ${shown(target)}/`);
      ctx.fs.mkdirp(target, m.mode, ctx.uid, ctx.gid);
    } else {
      if (!ctx.fs.exists(parent)) ctx.fs.mkdirp(parent, 0o777 & ~ctx.umask, ctx.uid, ctx.gid);
      const refused = access.write(target);
      if (refused !== null) {
        lines.push(`error:  cannot create ${shown(target)}`, `        ${refused}`);
        exitCode = 50;
        continue;
      }
      const verb = deflateRatio(m.content ?? '').startsWith('stored') ? ' extracting' : '  inflating';
      lines.push(`${verb}: ${shown(target).padEnd(22)}  `);
      ctx.fs.writeFile(target, m.content ?? '', ctx.uid, ctx.gid, ctx.umask);
      ctx.fs.chmod(target, m.mode);
    }
    // Only root preserves archived ownership (real tar/unzip semantics);
    // other users own what they extract.
    if (ctx.uid === 0) ctx.fs.chown(target, m.uid, m.gid);
  }
  return { lines, exitCode };
}

function firstMissing(ctx: ArchiveCtx, path: string): string {
  let missing = path;
  for (;;) {
    const parent = missing.slice(0, missing.lastIndexOf('/')) || '/';
    if (parent === '/' || ctx.fs.exists(parent)) return missing;
    missing = parent;
  }
}

function formatDate(ms: number): string {
  const d = new Date(ms);
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ` +
    `${p(d.getHours())}:${p(d.getMinutes())}`;
}

// ── gzip / gunzip / zcat ────────────────────────────────────────────

// ── zip / unzip ─────────────────────────────────────────────────────

function deflateRatio(content: string): string {
  const original = fileTextByteLength(content);
  const deflated = original === 0 ? 0 : gzipCompress(fileTextToBytes(content), 6).length - GZIP_ENVELOPE_BYTES;
  return deflated >= original ? 'stored 0%' : `deflated ${Math.round((original - deflated) * 100 / original)}%`;
}

export function cmdZip(ctx: ArchiveCtx, args: string[]): CmdResult {
  const recurse = args.includes('-r') || args.includes('--recurse-paths');
  const operands = args.filter((a) => !a.startsWith('-'));
  if (operands.length === 0) {
    return {
      output: 'zip error: Nothing to do! (try: zip -r archive.zip . -i pattern)',
      exitCode: 12,
    };
  }
  const archiveName = basename(operands[0]).includes('.')
    ? operands[0] : `${operands[0]}.zip`;
  const archiveAbs = ctx.fs.normalizePath(archiveName, ctx.cwd);
  const sources = operands.slice(1);
  if (sources.length === 0) {
    return {
      output: `\nzip error: Nothing to do! (${archiveName})`,
      exitCode: 12,
    };
  }

  // Info-ZIP updates an existing archive in place.
  const existingRaw = ctx.fs.readFile(archiveAbs);
  const members: ArchiveMember[] = existingRaw
    ? (unpackMembers(ZIP_MAGIC, existingRaw) ?? []) : [];
  const known = new Set(members.map((m) => m.path));

  const lines: string[] = [];
  let matchedAny = false;
  const access = ctx.access ?? UNRESTRICTED_ACCESS;
  const skipped = { files: 0, bytes: 0 };
  for (const src of sources) {
    const fresh: ArchiveMember[] = [];
    const unreadable = new Set<string>();
    if (!collect(ctx, ctx.cwd, src, fresh, recurse, unreadable)) {
      lines.push(`\tzip warning: name not matched: ${src}`);
      continue;
    }
    matchedAny = true;
    for (const m of fresh) {
      const verb = known.has(m.path) ? 'updating' : 'adding';
      if (unreadable.has(m.path)) {
        lines.push(`  ${verb}: ${m.path}`, 'zip warning: Permission denied', `\tzip warning: could not open for reading: ${m.path}`);
        skipped.files += 1;
        skipped.bytes += ctx.fs.resolveInode(ctx.fs.normalizePath(m.path, ctx.cwd))?.size ?? 0;
        continue;
      }
      const idx = members.findIndex((e) => e.path === m.path);
      if (idx >= 0) members[idx] = m; else members.push(m);
      known.add(m.path);
      lines.push(m.type === 'dir'
        ? `  ${verb}: ${m.path} (stored 0%)`
        : `  ${verb}: ${m.path} (${deflateRatio(m.content ?? '')})`);
    }
  }
  if (!matchedAny) {
    lines.push(`\nzip error: Nothing to do! (${archiveName})`);
    return { output: lines.join('\n'), exitCode: 12 };
  }
  const refused = access.write(archiveAbs);
  if (refused !== null) {
    return { output: `zip I/O error: ${refused}\nzip error: Could not create output file (${archiveName})`, exitCode: 15 };
  }
  ctx.fs.writeFile(archiveAbs, packMembers(ZIP_MAGIC, members),
    ctx.uid, ctx.gid, ctx.umask);
  if (skipped.files > 0) {
    const read = members.reduce((total, member) => total + fileTextByteLength(member.content ?? ''), 0);
    lines.push(
      '', 'zip warning: Not all files were readable',
      `  files/entries read:  ${members.length} (${read} bytes)  skipped:  ${skipped.files} (${skipped.bytes} bytes)`);
    return { output: lines.join('\n'), exitCode: 18 };
  }
  return { output: lines.join('\n'), exitCode: 0 };
}

export function cmdUnzip(ctx: ArchiveCtx, args: string[]): CmdResult {
  const list = args.includes('-l');
  const dIdx = args.findIndex((a) => a === '-d');
  const destDir = dIdx >= 0 ? args[dIdx + 1] : undefined;
  const operands = args.filter((a, i) =>
    !a.startsWith('-') && (dIdx < 0 || i !== dIdx + 1));
  if (operands.length === 0) {
    return {
      output: 'UnZip 6.00 of 20 April 2009, by Debian. Original by Info-ZIP.\n\n' +
        'Usage: unzip [-Z] [-opts[modifiers]] file[.zip] [list] [-x xlist] [-d exdir]',
      exitCode: 0,
    };
  }
  const name = operands[0];
  let abs = ctx.fs.normalizePath(name, ctx.cwd);
  if (!ctx.fs.exists(abs) && !name.endsWith('.zip')) {
    abs = ctx.fs.normalizePath(`${name}.zip`, ctx.cwd);
  }
  const raw = ctx.fs.readFile(abs);
  if (raw === null) {
    return {
      output: `unzip:  cannot find or open ${name}, ${name}.zip or ${name}.ZIP.`,
      exitCode: 9,
    };
  }
  const members = unpackMembers(ZIP_MAGIC, raw);
  if (!members) {
    return {
      output: `Archive:  ${name}\n` +
        '  End-of-central-directory signature not found.  Either this file is not\n' +
        '  a zipfile, or it constitutes one disk of a multi-part archive.',
      exitCode: 9,
    };
  }
  if (list) {
    const rows = members.map((m) => {
      const len = (m.content ?? '').length;
      return `${padToWidth(String(len), 9, 'right')}  ${formatDate(m.mtime)}   ${m.path}`;
    });
    const total = members.reduce((s, m) => s + (m.content ?? '').length, 0);
    return {
      output: [
        `Archive:  ${name}`,
        '  Length      Date    Time    Name',
        '---------  ---------- -----   ----',
        ...rows,
        '---------                     -------',
        `${padToWidth(String(total), 9, 'right')}                     ${members.length} files`,
      ].join('\n'),
      exitCode: 0,
    };
  }
  const base = destDir ? ctx.fs.normalizePath(destDir, ctx.cwd) : ctx.cwd;
  if (destDir) ctx.fs.mkdirp(base, 0o755, ctx.uid, ctx.gid);
  const restored = restore(ctx, base, members);
  return { output: [`Archive:  ${name}`, ...restored.lines].join('\n'), exitCode: restored.exitCode };
}
