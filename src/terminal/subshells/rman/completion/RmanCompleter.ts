import type { CompletionItem } from '@/terminal/completion/sql/types';
import { GrammarCompleter, type GrammarCompletion } from '@/terminal/completion';
import { RMAN_TEMPLATES } from './RmanGrammar';

export interface RmanCompletionSources {
  tablespaces(): readonly string[];
  datafiles(): readonly number[];
  tags(): readonly string[];
  backupSets(): readonly number[];
  scripts(): readonly string[];
}

const ENCRYPTION_ALGORITHMS = ['AES128', 'AES192', 'AES256'];
const COMPRESSION_ALGORITHMS = ['BASIC', 'LOW', 'MEDIUM', 'HIGH'];

export class RmanCompleter {
  private readonly grammar: GrammarCompleter;

  constructor(private readonly sources: RmanCompletionSources) {
    this.grammar = new GrammarCompleter(RMAN_TEMPLATES, {
      tablespace: () => sources.tablespaces(),
      datafile: () => sources.datafiles().map(String),
      tag: () => sources.tags(),
      backupset: () => sources.backupSets().map(String),
      script: () => sources.scripts(),
      algorithm: () => ENCRYPTION_ALGORITHMS,
      compression: () => COMPRESSION_ALGORITHMS,
    });
  }

  complete(line: string): GrammarCompletion {
    return this.grammar.complete(line);
  }

  items(line: string): { readonly items: readonly CompletionItem[]; readonly start: number } {
    const { candidates, start } = this.grammar.complete(line);
    const described = new Map<string, CompletionItem>();
    const note = (text: string, kind: CompletionItem['kind'], detail: string): void => {
      const known = described.get(text);
      described.set(text, known === undefined ? { text, kind, detail } : { ...known, detail: `${known.detail} / ${detail}` });
    };
    this.sources.tablespaces().forEach((name) => note(name, 'tablespace', 'tablespace'));
    this.sources.datafiles().forEach((number) => note(String(number), 'value', 'datafile'));
    this.sources.tags().forEach((name) => note(name, 'value', 'backup tag'));
    this.sources.backupSets().forEach((key) => note(String(key), 'value', 'backup set'));
    this.sources.scripts().forEach((name) => note(name, 'value', 'stored script'));
    return { start, items: candidates.map((text, rank) => ({ ...(described.get(text) ?? { text, kind: 'keyword' as const }), tier: 1 + rank / 1000 })) };
  }

  isComplete(line: string): boolean {
    return this.grammar.isComplete(line);
  }
}
