export class PatternError extends Error {}

const PCRE_ALWAYS_ESCAPED = new Set(['.', '+', '|', '(', ')']);

function atPathElementStart(regex: string, pattern: string, position: number): boolean {
  if (!regex.endsWith('/')) return false;
  let next = position;
  while (pattern[next] === '*') next += 1;
  return next === pattern.length || pattern[next] === '/';
}

export interface CompiledPattern {
  readonly source: string;
  readonly literal: boolean;
  readonly literalLength: number;
}

export function compilePattern(pattern: string): CompiledPattern {
  let regex = '';
  let firstWildcard = -1;
  let inClass = false;
  const alternatives: number[] = [];
  const wildcard = (at: number): void => { if (firstWildcard < 0) firstWildcard = at; };
  let at = 0;
  while (at < pattern.length) {
    const ch = pattern[at];
    if (ch === '\\') {
      const escaped = pattern[at + 1];
      if (escaped === undefined) throw new PatternError("Regex error: trailing '\\' escape character");
      regex += /[\w/-]/.test(escaped) ? escaped : `\\${escaped}`;
      at += 2;
      continue;
    }
    if (inClass) {
      if (ch === ']') inClass = false;
      regex += ch === '[' ? '\\[' : ch;
      at += 1;
      continue;
    }
    switch (ch) {
      case '*': {
        if (atPathElementStart(regex, pattern, at)) regex += '[^/]';
        wildcard(at);
        const deep = pattern[at + 1] === '*';
        regex += deep ? '[^]*' : '[^/]*';
        at += deep ? 2 : 1;
        continue;
      }
      case '?': wildcard(at); regex += '[^/]'; break;
      case '[': wildcard(at); inClass = true; regex += '['; break;
      case ']': throw new PatternError('Regex grouping error: Invalid close ], no matching open [ detected');
      case '{': wildcard(at); alternatives.push(0); regex += '('; break;
      case '}': {
        const commas = alternatives.pop();
        if (commas === undefined) throw new PatternError('Regex grouping error: Invalid close }, no matching open { detected');
        if (commas === 0) throw new PatternError('Regex grouping error: Invalid number of items between {}');
        regex += ')';
        break;
      }
      case ',':
        if (alternatives.length > 0) {
          alternatives[alternatives.length - 1] += 1;
          regex += '|';
        } else regex += ',';
        break;
      case '^': case '$': regex += `\\${ch}`; break;
      default: regex += PCRE_ALWAYS_ESCAPED.has(ch) ? `\\${ch}` : ch;
    }
    at += 1;
  }
  if (inClass || alternatives.length > 0) {
    throw new PatternError('Regex grouping error: Unclosed grouping or character class, expecting close }');
  }
  return { source: regex, literal: firstWildcard < 0, literalLength: firstWildcard < 0 ? pattern.length : firstWildcard };
}

export type VariableSet = ReadonlyMap<string, readonly string[]>;

const VARIABLE = /@\{([^}]*)\}/;

export class VariableError extends Error {}

export function expandVariables(text: string, variables: VariableSet, resolving: readonly string[] = []): string[] {
  const found = VARIABLE.exec(text);
  if (found === null) return [text];
  const name = found[1];
  if (resolving.includes(name)) throw new VariableError(`Variable @{${name}} is referenced recursively (by @{${resolving[resolving.length - 1]}})`);
  const values = variables.get(name);
  if (values === undefined) throw new VariableError(`Found reference to variable ${name}, but is never declared`);
  const before = text.slice(0, found.index);
  const after = expandVariables(text.slice(found.index + found[0].length), variables, resolving);
  return values.flatMap((value) => expandVariables(value, variables, [...resolving, name])).flatMap((value) => after.map((rest) => before + value + rest));
}

const squeezedSlashes = (path: string): string => (path.startsWith('//') && !path.startsWith('///') ? `/${path.slice(1).replace(/\/+/g, '/')}` : path.replace(/\/+/g, '/'));

export class PathMatcher {
  private readonly regex: RegExp;
  readonly literal: boolean;
  readonly literalLength: number;

  constructor(expanded: readonly string[]) {
    const compiled = expanded.map((text) => compilePattern(squeezedSlashes(text)));
    this.regex = new RegExp(`^(?:${compiled.map(({ source }) => source).join('|')})$`);
    this.literal = compiled.every(({ literal }) => literal);
    this.literalLength = Math.max(0, ...compiled.map(({ literalLength }) => literalLength));
  }

  matches(path: string): boolean { return this.regex.test(path); }
}
