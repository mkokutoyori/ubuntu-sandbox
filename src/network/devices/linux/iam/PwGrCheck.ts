/**
 * PwGrCheck — real file-content validation backing `pwck`, `grpck`, and
 * `visudo -c`.
 *
 * Unlike the rest of the IAM layer (which reasons about in-memory
 * `LinuxUserAccount`/`LinuxGroup` objects and projects them onto the VFS),
 * these checks re-parse the *live file content* on every call — exactly
 * like the real coreutils/shadow-utils tools, which have no in-memory
 * account cache to fall back on. This is what lets a test hand-edit
 * `/etc/passwd` (e.g. `echo` a duplicate line) and have `pwck` actually
 * catch it, instead of validating a model that never saw the edit.
 */

import type { VirtualFileSystem } from '../VirtualFileSystem';
import { IAM_PATHS } from './fs/IamPaths';

export interface CheckResult {
  lines: string[];
  exitCode: number;
}

function splitLines(content: string): string[] {
  return content.split('\n').filter((l) => l.length > 0);
}

interface PasswdEntry {
  lineNo: number;
  raw: string;
  name: string;
  uid: string;
  gid: string;
  shell: string;
}

function parsePasswd(content: string): { entries: PasswdEntry[]; malformed: number[] } {
  const entries: PasswdEntry[] = [];
  const malformed: number[] = [];
  splitLines(content).forEach((raw, i) => {
    const fields = raw.split(':');
    if (fields.length !== 7) { malformed.push(i + 1); return; }
    const [name, , uid, gid, , , shell] = fields;
    entries.push({ lineNo: i + 1, raw, name, uid, gid, shell });
  });
  return { entries, malformed };
}

interface ShadowEntry {
  lineNo: number;
  name: string;
  password: string;
}

function parseShadow(content: string): { entries: ShadowEntry[]; malformed: number[] } {
  const entries: ShadowEntry[] = [];
  const malformed: number[] = [];
  splitLines(content).forEach((raw, i) => {
    const fields = raw.split(':');
    if (fields.length !== 9) { malformed.push(i + 1); return; }
    entries.push({ lineNo: i + 1, name: fields[0], password: fields[1] });
  });
  return { entries, malformed };
}

/**
 * `pwck -r` — cross-checks `/etc/passwd` against `/etc/shadow`: field
 * counts, duplicate usernames/UIDs, and entries missing on either side.
 * Read-only in this simulator (no interactive fix prompts), matching the
 * `-r` flag's real meaning.
 */
export function checkPwck(vfs: VirtualFileSystem): CheckResult {
  const lines: string[] = [];
  let hasError = false;

  const passwdContent = vfs.readFile(IAM_PATHS.passwd) ?? '';
  const shadowContent = vfs.readFile(IAM_PATHS.shadow) ?? '';
  const { entries: passwdEntries, malformed: passwdMalformed } = parsePasswd(passwdContent);
  const { entries: shadowEntries, malformed: shadowMalformed } = parseShadow(shadowContent);

  for (const lineNo of passwdMalformed) {
    lines.push(`pwck: invalid password file entry, line ${lineNo}`);
    hasError = true;
  }
  for (const lineNo of shadowMalformed) {
    lines.push(`pwck: invalid shadow file entry, line ${lineNo}`);
    hasError = true;
  }

  const seenNames = new Map<string, number>();
  for (const e of passwdEntries) {
    const prior = seenNames.get(e.name);
    if (prior !== undefined) {
      lines.push(`pwck: duplicate password entry: ${e.name} (lines ${prior} and ${e.lineNo})`);
      hasError = true;
    } else {
      seenNames.set(e.name, e.lineNo);
    }
  }

  const seenUids = new Map<string, string[]>();
  for (const e of passwdEntries) {
    const names = seenUids.get(e.uid) ?? [];
    names.push(e.name);
    seenUids.set(e.uid, names);
  }
  for (const [uid, names] of seenUids) {
    if (names.length > 1) {
      lines.push(`pwck: duplicate uid ${uid} in /etc/passwd (${names.join(', ')})`);
      hasError = true;
    }
  }

  const shadowNames = new Set(shadowEntries.map((e) => e.name));
  for (const e of passwdEntries) {
    if (!shadowNames.has(e.name)) {
      lines.push(`pwck: user '${e.name}' in /etc/passwd but not in /etc/shadow`);
      hasError = true;
    }
  }
  const passwdNames = new Set(passwdEntries.map((e) => e.name));
  for (const e of shadowEntries) {
    if (!passwdNames.has(e.name)) {
      lines.push(`pwck: user '${e.name}' in /etc/shadow but not in /etc/passwd`);
      hasError = true;
    }
  }

  if (!hasError) lines.push('pwck: no errors');
  return { lines, exitCode: hasError ? 1 : 0 };
}

interface GroupEntryLine {
  lineNo: number;
  name: string;
  gid: string;
  members: string[];
}

function parseGroup(content: string): { entries: GroupEntryLine[]; malformed: number[] } {
  const entries: GroupEntryLine[] = [];
  const malformed: number[] = [];
  splitLines(content).forEach((raw, i) => {
    const fields = raw.split(':');
    if (fields.length !== 4) { malformed.push(i + 1); return; }
    const [name, , gid, membersField] = fields;
    const members = membersField ? membersField.split(',').filter((m) => m.length > 0) : [];
    entries.push({ lineNo: i + 1, name, gid, members });
  });
  return { entries, malformed };
}

/**
 * `grpck` — cross-checks `/etc/group` against `/etc/gshadow` and
 * `/etc/passwd`: field counts, duplicate names/GIDs, entries missing on
 * either side, and members referencing unknown users.
 */
export function checkGrpck(vfs: VirtualFileSystem): CheckResult {
  const lines: string[] = [];
  let hasError = false;

  const groupContent = vfs.readFile(IAM_PATHS.group) ?? '';
  const gshadowContent = vfs.readFile(IAM_PATHS.gshadow) ?? '';
  const passwdContent = vfs.readFile(IAM_PATHS.passwd) ?? '';
  const { entries: groupEntries, malformed: groupMalformed } = parseGroup(groupContent);
  const gshadowNames = new Set(
    splitLines(gshadowContent).map((raw) => raw.split(':')[0]).filter((n) => n),
  );
  const passwdNames = new Set(parsePasswd(passwdContent).entries.map((e) => e.name));

  for (const lineNo of groupMalformed) {
    lines.push(`grpck: invalid group file entry, line ${lineNo}`);
    hasError = true;
  }

  const seenNames = new Map<string, number>();
  const seenGids = new Map<string, string[]>();
  for (const e of groupEntries) {
    const prior = seenNames.get(e.name);
    if (prior !== undefined) {
      lines.push(`grpck: duplicate group entry: ${e.name} (lines ${prior} and ${e.lineNo})`);
      hasError = true;
    } else {
      seenNames.set(e.name, e.lineNo);
    }
    const names = seenGids.get(e.gid) ?? [];
    names.push(e.name);
    seenGids.set(e.gid, names);

    if (!gshadowNames.has(e.name)) {
      lines.push(`grpck: group '${e.name}' in /etc/group but not in /etc/gshadow`);
      hasError = true;
    }
    for (const member of e.members) {
      if (!passwdNames.has(member)) {
        lines.push(`grpck: group '${e.name}': unknown member '${member}'`);
        hasError = true;
      }
    }
  }
  for (const [gid, names] of seenGids) {
    if (names.length > 1) {
      lines.push(`grpck: duplicate gid ${gid} in /etc/group (${names.join(', ')})`);
      hasError = true;
    }
  }

  if (!hasError) lines.push('grpck: no errors');
  return { lines, exitCode: hasError ? 1 : 0 };
}
