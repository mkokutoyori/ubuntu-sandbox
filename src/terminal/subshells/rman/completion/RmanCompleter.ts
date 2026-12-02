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

  constructor(sources: RmanCompletionSources) {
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

  isComplete(line: string): boolean {
    return this.grammar.isComplete(line);
  }
}
