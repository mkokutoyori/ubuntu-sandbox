import { getoptDiagnostic, shortOptions, type LongOption } from '../commands/Getopt';
import { accessAclOf, isMinimal, type Acl, type AclEntry } from './PosixAcl';
import { aclQuote, aclToText, permissionText, qualifierName, type AclTextOptions } from './AclText';
import { ACL_VERSION, AclStreams, inputLines, type AclCommandHost, type AclCommandResult } from './AclHost';
import { walkAcls, type WalkedFile, type WalkMode } from './AclWalk';

const OPTSTRING = 'aceEsRLPtpndvh';
const flag = (name: string, letter: string): LongOption => ({ name, letter, takesArgument: false });
const LONG: readonly LongOption[] = [
  flag('access', 'a'), flag('omit-header', 'c'), flag('all-effective', 'e'), flag('no-effective', 'E'), flag('skip-base', 's'),
  flag('recursive', 'R'), flag('logical', 'L'), flag('physical', 'P'), flag('tabular', 't'), flag('absolute-names', 'p'),
  flag('numeric', 'n'), flag('one-file-system', ''), flag('default', 'd'), flag('version', 'v'), flag('help', 'h'),
];

const HELP = `getfacl ${ACL_VERSION} -- get file access control lists
Usage: getfacl [-${OPTSTRING}] file ...
  -a, --access            display the file access control list only
  -d, --default           display the default access control list only
  -c, --omit-header       do not display the comment header
  -e, --all-effective     print all effective rights
  -E, --no-effective      print no effective rights
  -s, --skip-base         skip files that only have the base entries
  -R, --recursive         recurse into subdirectories
  -L, --logical           logical walk, follow symbolic links
  -P, --physical          physical walk, do not follow symbolic links
  -t, --tabular           use tabular output format
  -n, --numeric           print numeric user/group identifiers
      --one-file-system   skip files on different filesystems
  -p, --absolute-names    don't strip leading '/' in pathnames
  -v, --version           print version and exit
  -h, --help              this help text`;

interface Display {
  access: boolean;
  defaults: boolean;
  header: boolean;
  skipBase: boolean;
  tabular: boolean;
  absolute: boolean;
  numeric: boolean;
  recursive: boolean;
  effective: 'none' | 'some' | 'all';
  mode: WalkMode;
}

const TABULAR_TAG: Readonly<Record<AclEntry['tag'], string>> = {
  'user-obj': 'USER', user: 'user', 'group-obj': 'GROUP', group: 'group', mask: 'mask', other: 'other',
};
const TAG_RANK: readonly AclEntry['tag'][] = ['user-obj', 'user', 'group-obj', 'group', 'mask', 'other'];
const NAME_WIDTH = 8;

function shownPermission(entry: AclEntry | undefined, acl: Acl): string {
  if (entry === undefined) return '   ';
  const text = permissionText(entry.perm);
  const mask = acl.find(({ tag }) => tag === 'mask');
  if (mask === undefined || !['user', 'group-obj', 'group'].includes(entry.tag)) return text;
  const limit = permissionText(mask.perm);
  return [...text].map((char, at) => (limit[at] === '-' ? char.toUpperCase() : char)).join('');
}

function tabularLines(file: WalkedFile, shownPath: string, access: Acl, defaults: Acl, host: AclCommandHost, numeric: boolean): string[] {
  const nameOf = (entry: AclEntry): string => {
    const id = entry.tag === 'user-obj' ? file.inode.uid : entry.tag === 'group-obj' ? file.inode.gid : entry.id;
    const tag = entry.tag === 'user-obj' ? 'user' : entry.tag === 'group-obj' ? 'group' : entry.tag;
    return aclQuote(qualifierName({ ...entry, tag, id }, host.names, numeric), '\t\n\r');
  };
  const width = Math.max(NAME_WIDTH, ...[...access, ...defaults].map((entry) => nameOf(entry).length));
  const keyOf = (entry: AclEntry): string => `${entry.tag}/${entry.id ?? ''}`;
  const rows = new Map<string, { access?: AclEntry; defaults?: AclEntry }>();
  for (const entry of access) rows.set(keyOf(entry), { access: entry });
  for (const entry of defaults) rows.set(keyOf(entry), { ...rows.get(keyOf(entry)), defaults: entry });
  const entries = [...rows.values()].sort((a, b) => {
    const [left, right] = [a.access ?? a.defaults!, b.access ?? b.defaults!];
    return TAG_RANK.indexOf(left.tag) - TAG_RANK.indexOf(right.tag) || (left.id ?? 0) - (right.id ?? 0);
  });
  return [`# file: ${shownPath}`, ...entries.map((row) => {
    const entry = (row.access ?? row.defaults)!;
    return `${TABULAR_TAG[entry.tag].padEnd(5)}  ${nameOf(entry).padEnd(width)}  ${shownPermission(row.access, access)}  ${shownPermission(row.defaults, defaults)}`;
  })];
}

function flagsText(mode: number): string {
  return `${mode & 0o4000 ? 's' : '-'}${mode & 0o2000 ? 's' : '-'}${mode & 0o1000 ? 't' : '-'}`;
}

export function runGetfacl(args: readonly string[], host: AclCommandHost, stdin?: string): AclCommandResult {
  const streams = new AclStreams();
  const display: Display = {
    access: false, defaults: false, header: true, skipBase: false, tabular: false, absolute: false, numeric: false, recursive: false,
    effective: 'some', mode: 'default',
  };
  const paths: string[] = [];
  const synopsis = (): AclCommandResult => {
    streams.err(`Usage: getfacl [-${OPTSTRING}] file ...`);
    streams.err("Try `getfacl --help' for more information.");
    return streams.result(2);
  };
  for (const option of shortOptions(args, OPTSTRING, LONG)) {
    if (option.kind === 'operand') { paths.push(option.value); continue; }
    if (option.kind !== 'option') {
      streams.err(getoptDiagnostic('getfacl', option));
      return synopsis();
    }
    switch (option.letter) {
      case 'a': display.access = true; break;
      case 'd': display.defaults = true; break;
      case 'c': display.header = false; break;
      case 'e': display.effective = 'all'; break;
      case 'E': display.effective = 'none'; break;
      case 's': display.skipBase = true; break;
      case 'R': display.recursive = true; break;
      case 'L': display.mode = 'logical'; break;
      case 'P': display.mode = 'physical'; break;
      case 't': display.tabular = true; break;
      case 'p': display.absolute = true; break;
      case 'n': display.numeric = true; break;
      case 'v': streams.out(`getfacl ${ACL_VERSION}`); return streams.result(0);
      case 'h': streams.out(HELP); return streams.result(0);
    }
  }
  if (!display.access && !display.defaults) { display.access = true; display.defaults = true; }
  if (paths.length === 0) return synopsis();

  let failed = false;
  let warned = false;
  const strip = (path: string): string => {
    if (display.absolute) return path;
    if (path.startsWith('/') && !warned) {
      warned = true;
      streams.err("getfacl: Removing leading '/' from absolute path names");
    }
    return path.replace(/^(\.(?=\/))?\/+/, '') || '.';
  };
  const print = (file: WalkedFile): void => {
    const { inode } = file;
    const access: Acl = display.access ? accessAclOf(inode) : [];
    const defaults: Acl = display.defaults && inode.type === 'directory' ? inode.defaultAcl ?? [] : [];
    if (display.skipBase && isMinimal(access) && defaults.length === 0) return;
    const shownPath = aclQuote(strip(file.path), '\n\r');
    if (display.tabular) {
      for (const line of tabularLines(file, shownPath, access, defaults, host, display.numeric)) streams.out(line);
    } else {
      const options: AclTextOptions = {
        names: host.names, numeric: display.numeric, effective: display.effective, smartIndent: host.stdoutIsTerminal,
      };
      if (display.header) {
        const owner = (display.numeric ? null : host.names.userName(inode.uid)) ?? String(inode.uid);
        const group = (display.numeric ? null : host.names.groupName(inode.gid)) ?? String(inode.gid);
        streams.out(`# file: ${shownPath}`);
        streams.out(`# owner: ${aclQuote(owner, ' \t\n\r')}`);
        streams.out(`# group: ${aclQuote(group, ' \t\n\r')}`);
        if ((inode.permissions & 0o7000) !== 0) streams.out(`# flags: ${flagsText(inode.permissions)}`);
      }
      if (access.length > 0) streams.out(aclToText(access, options));
      if (defaults.length > 0) streams.out(aclToText(defaults, { ...options, ...(display.access ? { prefix: 'default:' } : {}) }));
    }
    if (access.length > 0 || defaults.length > 0 || display.header) streams.out('');
  };
  for (const path of paths.flatMap((name) => (name === '-' ? inputLines(stdin ?? '').filter((line) => line !== '') : [name]))) {
    for (const step of walkAcls(host, path, display)) {
      if (step.kind === 'file') print(step.file);
      else {
        failed = true;
        streams.err(`getfacl: ${aclQuote(step.path, '\n\r')}: ${step.reason}`);
      }
    }
  }
  return streams.result(failed ? 1 : 0);
}
