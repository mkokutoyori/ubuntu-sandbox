import { PathMatcher, expandVariables, type VariableSet, VariableError } from '../PathPattern';

type Access = 'r' | 'w' | 'x';
type Ranks = Readonly<Record<Access, number>>;

interface RankedPattern {
  readonly depth: number;
  readonly matcher: PathMatcher;
  readonly ranks: Ranks;
}

const rankOf = (ranks: Ranks, mode: string): number | null => {
  const found = (['r', 'w', 'x'] as const).filter((access) => mode.includes(access)).map((access) => ranks[access]);
  return found.length === 0 ? null : Math.max(...found);
};

export class SeverityDatabase {
  private readonly capabilities = new Map<string, number>();
  private readonly files = new Map<string, Ranks>();
  private readonly patterns: RankedPattern[] = [];
  private variables: VariableSet = new Map();

  constructor(text: string) {
    for (const line of text.split('\n').map((raw) => raw.trim())) {
      if (line === '' || line.startsWith('#')) continue;
      const [subject, ...values] = line.split(/\s+/);
      if (subject.startsWith('CAP_')) this.capabilities.set(subject, Number(values[0]));
      else if (subject.startsWith('/')) {
        const [r, w, x] = values.map(Number);
        if (!subject.includes('*')) this.files.set(subject, { r, w, x });
        else this.patterns.push({ depth: subject.split('/').findIndex((piece) => piece.includes('*')), matcher: new PathMatcher([subject]), ranks: { r, w, x } });
      }
    }
    this.patterns.sort((a, b) => b.depth - a.depth);
  }

  useVariables(variables: VariableSet): void { this.variables = variables; }

  rankCapability(name: string): number | 'unknown' { return this.capabilities.get(`CAP_${name.toUpperCase()}`) ?? 'unknown'; }

  highestCapabilityRank(): number { return Math.max(...this.capabilities.values()); }

  rankPath(path: string, mode: string): number | 'unknown' {
    const ranks = this.meant(path).map((candidate) => this.rankFile(candidate, mode)).filter((rank): rank is number => rank !== null);
    return ranks.length === 0 ? 'unknown' : Math.max(...ranks);
  }

  private meant(path: string): readonly string[] {
    if (!path.includes('@')) return [path];
    try {
      return expandVariables(path, this.variables).map((expanded) => expanded.replace(/\/{2,}/g, '/'));
    } catch (error) {
      if (error instanceof VariableError) return [];
      throw error;
    }
  }

  private rankFile(path: string, mode: string): number | null {
    const exact = this.files.get(path);
    if (exact !== undefined) return rankOf(exact, mode);
    const deepest = this.patterns.find(({ matcher }) => matcher.matches(path));
    if (deepest === undefined) return null;
    const found = this.patterns.filter(({ depth, matcher }) => depth === deepest.depth && matcher.matches(path)).map(({ ranks }) => rankOf(ranks, mode)).filter((rank): rank is number => rank !== null);
    return found.length === 0 ? null : Math.max(...found);
  }
}
