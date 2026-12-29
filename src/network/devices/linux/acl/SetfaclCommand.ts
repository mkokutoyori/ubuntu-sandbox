import { shortOptions, type LongOption } from '../commands/Getopt';
import {
  aclProblem, accessAclOf, entryOf, isMinimal, ordered, sameAcl, withRecalculatedMask, type Acl, type AclEntry, type AclTag,
} from './PosixAcl';
import { aclQuote, aclToText, aclUnquote } from './AclText';
import { parseAclLines, parseAclList, type AclGrammar, type AclKind, type AclStep } from './AclCommands';
import { ACL_VERSION, AclStreams, inputLines, type AclCommandHost, type AclCommandResult } from './AclHost';
import { walkAcls, type WalkedFile, type WalkMode } from './AclWalk';

const SPEC = '[-bkndRLP] { -m|-M|-x|-X ... } file ...';
const OPTSTRING = 'bkndvhm:M:x:X:RLP';
const flag = (name: string, letter: string): LongOption => ({ name, letter, takesArgument: false });
const taking = (name: string, letter: string): LongOption => ({ name, letter, takesArgument: true });
const LONG: readonly LongOption[] = [
  taking('set', 's'), taking('set-file', 'S'), flag('mask', 'r'), flag('recursive', 'R'), flag('logical', 'L'), flag('physical', 'P'),
  taking('restore', 'B'), flag('test', 't'), taking('modify', 'm'), taking('modify-file', 'M'), taking('remove', 'x'),
  taking('remove-file', 'X'), flag('default', 'd'), flag('no-mask', 'n'), flag('remove-all', 'b'), flag('remove-default', 'k'),
  flag('version', 'v'), flag('help', 'h'),
];

const HELP = `setfacl ${ACL_VERSION} -- set file access control lists
Usage: setfacl ${SPEC}
  -m, --modify=acl        modify the current ACL(s) of file(s)
  -M, --modify-file=file  read ACL entries to modify from file
  -x, --remove=acl        remove entries from the ACL(s) of file(s)
  -X, --remove-file=file  read ACL entries to remove from file
  -b, --remove-all        remove all extended ACL entries
  -k, --remove-default    remove the default ACL
      --set=acl           set the ACL of file(s), replacing the current ACL
      --set-file=file     read ACL entries to set from file
      --mask              do recalculate the effective rights mask
  -n, --no-mask           don't recalculate the effective rights mask
  -d, --default           operations apply to the default ACL
  -R, --recursive         recurse into subdirectories
  -L, --logical           logical walk, follow symbolic links
  -P, --physical          physical walk, do not follow symbolic links
      --restore=file      restore ACLs (inverse of \`getfacl -R')
      --test              test mode (ACLs are not modified)
  -v, --version           print version and exit
  -h, --help              this help text`;

interface Settings {
  recalculate: 'default' | 'always' | 'never';
  promote: boolean;
  test: boolean;
  recursive: boolean;
  mode: WalkMode;
}

interface Draft { acl: AclEntry[]; readonly before: Acl; maskGiven: boolean; modified: boolean }

const BASE_TAGS: readonly AclTag[] = ['user-obj', 'group-obj', 'other'];

function withoutExtended(acl: Acl): AclEntry[] {
  const mask = entryOf(acl, 'mask');
  return acl.filter(({ tag }) => BASE_TAGS.includes(tag))
    .map((entry) => (entry.tag === 'group-obj' && mask !== undefined ? { ...entry, perm: entry.perm & mask.perm } : entry));
}

class AclEdit {
  private readonly drafts = new Map<AclKind, Draft>();

  constructor(private readonly file: WalkedFile) {}

  draft(kind: AclKind): Draft {
    let draft = this.drafts.get(kind);
    if (draft === undefined) {
      const before = kind === 'access' ? accessAclOf(this.file.inode) : this.file.inode.defaultAcl ?? [];
      draft = { acl: [...before], before, maskGiven: false, modified: false };
      this.drafts.set(kind, draft);
    }
    return draft;
  }

  touched(kind: AclKind): Draft | null {
    const draft = this.drafts.get(kind);
    return draft !== undefined && draft.modified ? draft : null;
  }

  apply(step: AclStep): void {
    const draft = this.draft(step.kind);
    draft.modified = true;
    if (step.action === 'remove-acl') { draft.acl = []; return; }
    if (step.action === 'remove-extended') { draft.acl = withoutExtended(draft.acl); return; }
    if (step.tag === 'mask') draft.maskGiven = true;
    const others = draft.acl.filter((entry) => entry.tag !== step.tag || entry.id !== step.id);
    if (step.action === 'remove') { draft.acl = others; return; }
    const runs = step.conditionalExecute && (this.file.inode.type === 'directory' || draft.acl.some(({ perm }) => (perm & 1) !== 0));
    draft.acl = ordered([...others, { tag: step.tag, id: step.id, perm: step.perm | (runs ? 1 : 0) }]);
  }

  completeDefault(): void {
    const defaults = this.touched('default');
    if (defaults === null || defaults.acl.length === 0) return;
    for (const tag of BASE_TAGS) {
      const model = entryOf(defaults.acl, tag) === undefined ? entryOf(this.draft('access').acl, tag) : undefined;
      if (model !== undefined) defaults.acl = ordered([...defaults.acl, model]);
    }
  }
}

function settleMask(draft: Draft, recalculate: Settings['recalculate']): void {
  if (isMinimal(draft.acl)) return;
  const group = entryOf(draft.acl, 'group-obj');
  if (!draft.maskGiven && entryOf(draft.acl, 'mask') === undefined && group !== undefined) {
    draft.acl = ordered([...draft.acl, { ...group, tag: 'mask' }]);
  }
  if (recalculate !== 'never' && (!draft.maskGiven || recalculate === 'always')) draft.acl = withRecalculatedMask(draft.acl);
}

function editFile(file: WalkedFile, steps: readonly AclStep[], settings: Settings, host: AclCommandHost, streams: AclStreams): boolean {
  const edit = new AclEdit(file);
  for (const step of steps) edit.apply(step);
  edit.completeDefault();
  const access = edit.touched('access');
  const defaults = edit.touched('default');
  const text = (acl: Acl): string => aclToText(acl, { names: host.names, separator: ',' });
  for (const [kind, draft] of [['access', access], ['default', defaults]] as const) {
    if (draft === null || (kind === 'default' && draft.acl.length === 0)) continue;
    settleMask(draft, settings.recalculate);
    const problem = aclProblem(draft.acl);
    if (problem !== null) {
      streams.err(`setfacl: ${file.path}: Malformed ${kind} ACL \`${text(draft.acl)}': ${problem.text} at entry ${problem.at + 1}`);
      return false;
    }
  }
  const isDirectory = file.inode.type === 'directory';
  const newAccess = access !== null && !sameAcl(access.before, access.acl) ? access.acl : null;
  const newDefaults = defaults !== null && (isDirectory || !settings.recursive) && !sameAcl(defaults.before, defaults.acl) ? defaults.acl : null;
  if (settings.test) {
    const shown = (acl: Acl | null, prefix = ''): string => (acl === null ? '*' : aclToText(acl, { names: host.names, separator: ',', abbreviate: true, prefix }));
    streams.out(`${file.path}: ${shown(newAccess)},${shown(newDefaults, 'd:')}`);
    return true;
  }
  const refused = (acl: Acl | null, kind: AclKind): string | null => {
    if (acl === null) return null;
    if (host.uid !== 0 && host.uid !== file.inode.uid) return 'Operation not permitted';
    return host.vfs.setAcl(file.absolute, kind, acl);
  };
  const accessRefusal = refused(newAccess, 'access');
  if (accessRefusal !== null) { streams.err(`setfacl: ${file.path}: ${accessRefusal}`); return false; }
  if (newDefaults !== null && !isDirectory) {
    streams.err(`setfacl: ${file.path}: Only directories can have default ACLs`);
    return false;
  }
  const defaultRefusal = refused(newDefaults, 'default');
  if (defaultRefusal !== null) { streams.err(`setfacl: ${file.path}: ${defaultRefusal}`); return false; }
  return true;
}

interface SavedBlock { readonly line: number; path: string | null; owner: string | null; group: string | null; flags: number; readonly entries: string[] }

function savedBlocks(lines: readonly string[]): SavedBlock[] {
  const blocks: SavedBlock[] = [];
  let current: SavedBlock | null = null;
  for (const [index, line] of lines.entries()) {
    const text = line.trim();
    if (text === '') { current = null; continue; }
    if (current === null) {
      current = { line: index, path: null, owner: null, group: null, flags: 0, entries: [] };
      blocks.push(current);
    }
    const comment = /^#\s*(file|owner|group|flags):\s*(.*)$/.exec(text);
    if (comment === null) { if (!text.startsWith('#')) current.entries.push(text); continue; }
    const value = aclUnquote(comment[2]);
    if (comment[1] === 'file') current.path = value;
    else if (comment[1] === 'owner') current.owner = value;
    else if (comment[1] === 'group') current.group = value;
    else current.flags = (value[0] === 's' ? 0o4000 : 0) | (value[1] === 's' ? 0o2000 : 0) | (value[2] === 't' ? 0o1000 : 0);
  }
  return blocks;
}

function restore(source: string, name: string | null, settings: Settings, host: AclCommandHost, streams: AclStreams): number {
  const grammar: AclGrammar = { action: 'replace', promote: false, names: host.names };
  let status = 0;
  for (const block of savedBlocks(inputLines(source))) {
    if (block.path === null) {
      streams.err(name === null
        ? `setfacl: No filename found in line ${block.line} of standard input, aborting`
        : `setfacl: ${name}: No filename found in line ${block.line}, aborting`);
      return 1;
    }
    const steps = parseAclLines(block.entries, grammar);
    if ('failedLine' in steps) {
      streams.err(`setfacl: ${name ?? '(null)'}: Invalid argument in line ${block.line + steps.failedLine}`);
      return 1;
    }
    const absolute = host.resolve(block.path);
    const inode = host.refusal(absolute) === null ? host.vfs.resolveInode(absolute) : null;
    if (inode === null) {
      streams.err(`setfacl: ${block.path}: ${host.refusal(absolute) ?? host.vfs.absenceOf(absolute)}`);
      status = 1;
      continue;
    }
    const cleared: AclStep[] = [{ action: 'remove-acl', kind: 'access' }, { action: 'remove-acl', kind: 'default' }];
    if (!editFile({ path: block.path, absolute, inode }, [...cleared, ...steps], settings, host, streams)) { status = 1; continue; }
    if (settings.test) continue;
    const uid = block.owner === null ? null : host.names.uidOf(block.owner) ?? (/^\d+$/.test(block.owner) ? Number(block.owner) : null);
    const gid = block.group === null ? null : host.names.gidOf(block.group) ?? (/^\d+$/.test(block.group) ? Number(block.group) : null);
    if ((uid !== null && uid !== inode.uid) || (gid !== null && gid !== inode.gid)) {
      if (host.uid === 0) host.vfs.chown(absolute, uid ?? inode.uid, gid ?? inode.gid);
      else { streams.err(`setfacl: ${block.path}: Cannot change owner/group: Operation not permitted`); status = 1; }
    }
    if ((inode.permissions & 0o7000) !== block.flags) host.vfs.chmod(absolute, (inode.permissions & 0o777) | block.flags);
  }
  return status;
}

export function runSetfacl(args: readonly string[], host: AclCommandHost, stdin?: string): AclCommandResult {
  const streams = new AclStreams();
  const settings: Settings = { recalculate: 'default', promote: false, test: false, recursive: false, mode: 'default' };
  let steps: AclStep[] = [];
  let sawFiles = false;
  let status = 0;
  const synopsis = (): AclCommandResult => {
    streams.err(`Usage: setfacl ${SPEC}`);
    streams.err("Try `setfacl --help' for more information.");
    return streams.result(2);
  };
  const add = (parsed: readonly AclStep[], replacing: boolean): void => {
    const cleared = (['access', 'default'] as const).filter((kind) => replacing && parsed.some((step) => step.kind === kind));
    steps = [...steps, ...cleared.map((kind): AclStep => ({ action: 'remove-acl', kind })), ...parsed];
  };
  const opened = (name: string): string | null => {
    if (name === '-') return stdin ?? '';
    const read = host.readFile(name);
    if ('text' in read) return read.text;
    streams.err(`setfacl: ${aclQuote(name, '\n\r')}: ${read.refusal}`);
    return null;
  };
  for (const option of shortOptions(args, OPTSTRING, LONG)) {
    if (option.kind === 'operand') {
      if (steps.length === 0) return synopsis();
      sawFiles = true;
      status = 0;
      for (const path of option.value === '-' ? inputLines(stdin ?? '') : [option.value]) {
        for (const step of walkAcls(host, path, settings)) {
          if (step.kind === 'failed') { streams.err(`setfacl: ${step.path}: ${step.reason}`); status = 1; }
          else if (!editFile(step.file, steps, settings, host, streams)) status = 1;
        }
      }
      continue;
    }
    if (option.kind !== 'option') return synopsis();
    if (sawFiles) { steps = []; sawFiles = false; }
    const { letter, argument = '' } = option;
    switch (letter) {
      case 'b': steps.push({ action: 'remove-extended', kind: 'access' }, { action: 'remove-acl', kind: 'default' }); break;
      case 'k': steps.push({ action: 'remove-acl', kind: 'default' }); break;
      case 'n': settings.recalculate = 'never'; break;
      case 'r': settings.recalculate = 'always'; break;
      case 'd': settings.promote = true; break;
      case 'R': settings.recursive = true; break;
      case 'L': settings.mode = 'logical'; break;
      case 'P': settings.mode = 'physical'; break;
      case 't': settings.test = true; break;
      case 'v': streams.out(`setfacl ${ACL_VERSION}`); return streams.result(0);
      case 'h': streams.out(HELP); return streams.result(0);
      case 's': case 'm': case 'x': {
        const parsed = parseAclList(argument, { action: letter === 'x' ? 'remove' : 'replace', promote: settings.promote, names: host.names });
        if ('failedAt' in parsed) {
          streams.err(parsed.failedAt >= argument.length
            ? `setfacl: Option -${letter} incomplete`
            : `setfacl: Option -${letter}: Invalid argument near character ${parsed.failedAt + 1}`);
          return streams.result(2);
        }
        add(parsed, letter === 's');
        break;
      }
      case 'S': case 'M': case 'X': {
        const text = opened(argument);
        if (text === null) return streams.result(2);
        const parsed = parseAclLines(inputLines(text), { action: letter === 'X' ? 'remove' : 'replace', promote: settings.promote, names: host.names });
        if ('failedLine' in parsed) {
          streams.err(argument === '-'
            ? `setfacl: Invalid argument in line ${parsed.failedLine} of standard input`
            : `setfacl: Invalid argument in line ${parsed.failedLine} of file ${aclQuote(argument, '\n\r')}`);
          return streams.result(2);
        }
        add(parsed, letter === 'S');
        break;
      }
      case 'B': {
        sawFiles = true;
        const text = opened(argument);
        if (text === null) return streams.result(2);
        status = restore(text, argument === '-' ? null : argument, settings, host, streams);
        if (status !== 0) return streams.result(status);
        break;
      }
    }
  }
  return sawFiles ? streams.result(status) : synopsis();
}
