import { aclUnquote, type AccountNames } from './AclText';
import type { AclTag } from './PosixAcl';

export type AclKind = 'access' | 'default';

export interface AclEntryStep {
  readonly action: 'replace' | 'remove';
  readonly kind: AclKind;
  readonly tag: AclTag;
  readonly id: number | null;
  readonly perm: number;
  readonly conditionalExecute: boolean;
}

export type AclStep =
  | AclEntryStep
  | { readonly action: 'remove-extended'; readonly kind: AclKind }
  | { readonly action: 'remove-acl'; readonly kind: AclKind };

export interface AclGrammar {
  readonly action: 'replace' | 'remove';
  readonly promote: boolean;
  readonly names: AccountNames;
}

const SPACES = /[ \t\n\r]/;

class AclReader {
  at = 0;

  constructor(readonly text: string, private readonly grammar: AclGrammar) {}

  get char(): string { return this.text[this.at] ?? ''; }

  skipSpaces(): void { while (SPACES.test(this.char)) this.at++; }

  private skipKeyword(keyword: string): boolean {
    const start = this.at;
    this.skipSpaces();
    if (this.text.startsWith(keyword, this.at)) this.at += keyword.length;
    else if (this.char === keyword[0]) this.at++;
    else { this.at = start; return false; }
    this.skipSpaces();
    if (this.char === ':') { this.at++; return true; }
    if (this.char === ',' || this.char === '') return true;
    this.at = start;
    return false;
  }

  private token(): string {
    this.skipSpaces();
    const start = this.at;
    while (this.char !== '' && !'\r\n:,'.includes(this.char)) this.at++;
    const word = this.text.slice(start, this.at).trimEnd();
    if (this.char === ':') this.at++;
    return word;
  }

  private qualifier(kind: 'user' | 'group'): { tag: AclTag; id: number | null } | null {
    const start = this.at;
    const word = this.token();
    if (word === '') return { tag: `${kind}-obj`, id: null };
    const name = aclUnquote(word);
    const id = numericId(name) ?? (kind === 'user' ? this.grammar.names.uidOf(name) : this.grammar.names.gidOf(name));
    if (id === null) { this.at = start; return null; }
    return { tag: kind, id };
  }

  private skipEmptyQualifier(): void {
    this.skipSpaces();
    if (this.char === ':') this.at++;
  }

  private subject(): { tag: AclTag; id: number | null } | null {
    switch (this.char) {
      case 'u': this.skipKeyword('user'); return this.qualifier('user');
      case 'g': return this.skipKeyword('group') ? this.qualifier('group') : this.qualifier('user');
      case 'o':
      case 'm': {
        const tag = this.char === 'o' ? 'other' : 'mask';
        if (!this.skipKeyword(tag)) return this.qualifier('user');
        this.skipEmptyQualifier();
        return { tag, id: null };
      }
      default: return this.qualifier('user');
    }
  }

  private permissions(): { perm: number; conditionalExecute: boolean } | null {
    if (/[0-7]/.test(this.char)) {
      while (this.char === '0') this.at++;
      return { perm: /[1-7]/.test(this.char) ? Number(this.text[this.at++]) : 0, conditionalExecute: false };
    }
    const seen = new Set<string>();
    const start = this.at;
    for (; 'rwxX-'.includes(this.char) && this.char !== ''; this.at++) {
      if (this.char === '-') continue;
      if (seen.has(this.char)) return null;
      seen.add(this.char);
    }
    if (this.at === start) return null;
    return { perm: (seen.has('r') ? 4 : 0) | (seen.has('w') ? 2 : 0) | (seen.has('x') ? 1 : 0), conditionalExecute: seen.has('X') };
  }

  step(): AclStep | null {
    const { action, promote } = this.grammar;
    let kind: AclKind = promote ? 'default' : 'access';
    const start = this.at;
    if (this.skipKeyword('default')) {
      if (promote) { this.at = start; return null; }
      kind = 'default';
    }
    const subject = this.subject();
    if (subject === null) return null;
    this.skipSpaces();
    if (this.char === ',' || this.char === '') {
      return action === 'remove' ? { action, kind, ...subject, perm: 0, conditionalExecute: false } : null;
    }
    if (action === 'remove') return { action, kind, ...subject, perm: 0, conditionalExecute: false };
    const permissions = this.permissions();
    return permissions === null ? null : { action, kind, ...subject, ...permissions };
  }
}

function numericId(text: string): number | null {
  const value = /^-?\d+$/.test(text) ? (/^-?0\d/.test(text) ? parseInt(text, 8) : Number(text)) : /^0x[0-9a-f]+$/i.test(text) ? Number(text) : null;
  return value === null ? null : value < 0 ? value & 0xffff : value;
}

export function parseAclList(text: string, grammar: AclGrammar): readonly AclStep[] | { readonly failedAt: number } {
  const reader = new AclReader(text, grammar);
  const steps: AclStep[] = [];
  while (reader.char !== '') {
    const step = reader.step();
    if (step === null) return { failedAt: reader.at };
    steps.push(step);
    reader.skipSpaces();
    if (reader.char !== ',') break;
    reader.at++;
  }
  return reader.char === '' ? steps : { failedAt: reader.at };
}

export function parseAclLines(lines: readonly string[], grammar: AclGrammar): readonly AclStep[] | { readonly failedLine: number } {
  const steps: AclStep[] = [];
  for (const [index, line] of lines.entries()) {
    const text = line.trim();
    if (text === '' || text.startsWith('#')) continue;
    const reader = new AclReader(text, grammar);
    const step = reader.step();
    reader.skipSpaces();
    if (step === null || (reader.char !== '' && reader.char !== '#')) return { failedLine: index + 1 };
    steps.push(step);
  }
  return steps;
}
