import { compilePattern, PatternError } from './PathPattern';

const PROFILE_START = /^(\s*)((?:profile\s+)?)("[^"]+"|(?:[^\s"{]|\{[^{}\s]*\})+)((?:\s+(?:"[^"]+"|(?!flags\b|\(|xattrs\b)(?:[^\s"{(]|\{[^{}\s]*\})+))?)((?:\s+xattrs=\([^)]*\))?)((?:\s+(?:flags\s*=\s*)?\([^)]*\))?)\s*\{\s*(#.*)?$/;
const STARTS_A_PROFILE = /^\s*(?:profile\s+\S|"?[/@]|:)/;

export interface ProfileHeader {
  readonly indent: string;
  readonly keyword: boolean;
  readonly name: string;
  readonly attachment: string | null;
  readonly attributes: string;
  readonly flags: readonly string[];
  readonly comment: string;
}

const bare = (text: string): string => text.replace(/^"|"$/g, '');

export function profileHeaderOf(line: string): ProfileHeader | null {
  if (!STARTS_A_PROFILE.test(line)) return null;
  const found = PROFILE_START.exec(line);
  if (found === null) return null;
  const [, indent, keyword, name, attachment, attributes, flags, comment = ''] = found;
  return {
    indent, keyword: keyword !== '', name: bare(name), attachment: attachment.trim() === '' ? null : bare(attachment.trim()), attributes: attributes.trim(),
    flags: flags.trim().replace(/^(flags\s*=\s*)?\(|\)$/g, '').split(/[\s,]+/).filter((flag) => flag !== ''), comment,
  };
}

const quoted = (text: string): string => (/\s/.test(text) ? `"${text}"` : text);

export type HeaderKind = 'profile' | 'child' | 'hat';

type WrittenHeader = Pick<ProfileHeader, 'name' | 'attachment' | 'attributes' | 'flags'> & Partial<Pick<ProfileHeader, 'keyword' | 'comment'>>;

export function withProfileHeader(header: WrittenHeader, kind: HeaderKind, indent: string): string {
  const keyword = kind !== 'hat' && (header.keyword === true || header.attachment !== null || kind === 'child' || !header.name.startsWith('/'));
  const named = `${keyword ? 'profile ' : kind === 'hat' ? '^' : ''}${quoted(header.name)}`;
  const parts = [named, header.attachment === null ? '' : quoted(header.attachment), header.attributes, header.flags.length === 0 ? '' : `flags=(${header.flags.join(', ')})`];
  return `${indent}${parts.filter((part) => part !== '').join(' ')} {${header.comment === undefined || header.comment === '' ? '' : ` ${header.comment}`}`;
}

function represents(header: ProfileHeader, program: string): boolean {
  if (header.name === program) return true;
  try {
    return new RegExp(`^(?:${compilePattern(header.attachment ?? header.name).source})$`).test(program);
  } catch (error) {
    if (error instanceof PatternError) return false;
    throw error;
  }
}

export interface FlagChange {
  readonly added: string | null;
  readonly removed: readonly string[];
}

export interface FlagEdit {
  readonly text: string;
  readonly found: boolean;
  readonly shared: readonly string[];
}

export function withProfileFlags(text: string, program: string | null, change: FlagChange): FlagEdit {
  let found = false;
  const shared: string[] = [];
  const lines = text.split('\n').map((line) => {
    const header = profileHeaderOf(line);
    if (header === null || (program !== null && !represents(header, program))) return line;
    found = true;
    if (program !== null && program !== header.name) shared.push(header.name);
    const kept = header.flags.filter((flag) => !change.removed.includes(flag) && flag !== change.added);
    return withProfileHeader({ ...header, flags: [...kept, ...(change.added === null ? [] : [change.added])].sort() }, 'profile', header.indent);
  });
  return { text: lines.join('\n'), found, shared };
}

export function profileFileFor(files: ReadonlyArray<{ readonly path: string; readonly text: string }>, program: string): string | null {
  const heads = files.flatMap(({ path, text }) => text.split('\n').flatMap((line) => {
    const header = profileHeaderOf(line);
    return header === null ? [] : [{ path, header }];
  }));
  const exact = heads.find(({ header }) => (header.attachment ?? header.name) === program);
  return (exact ?? heads.find(({ header }) => /^[/@]/.test(header.attachment ?? header.name) && represents(header, program)))?.path ?? null;
}
