import type { Command } from '@/bash/parser/ASTNode';
import { CommandHistory } from '@/bash/history/CommandHistory';
import type { CompletionSpecs } from './CompletionBuiltins';
import { BucketTable, COMPLETION_BUCKETS } from './BucketTable';
import { AliasTable } from './AliasTable';
import type { CarriedVariables } from './Environment';
import { GetoptsPosition } from './GetoptsBuiltin';
import { HashedCommands } from './HashedCommands';
import { OutputLog } from './OutputLog';
import type { StdinSource } from './StdinSource';
import type { ShellConnection } from './ShellConnection';

export interface OutputConsole {
  log: OutputLog;
}

export type Sink =
  | { readonly kind: 'out' }
  | { readonly kind: 'err' }
  | { readonly kind: 'closed' }
  | { readonly kind: 'original'; readonly console: OutputConsole; readonly stream: 1 | 2 }
  | { readonly kind: 'connection'; readonly connection: ShellConnection }
  | { readonly kind: 'file'; readonly path: string; readonly cursor?: StdinSource };

export const spokenShellName = (argumentZero: string): string => argumentZero.slice(argumentZero.lastIndexOf('/') + 1);

export class ShellMemory {
  readonly traps = new Map<string, string>();
  readonly aliases = new AliasTable();
  readonly functions = new Map<string, Command>();
  readonly readonlyFunctions = new Set<string>();
  readonly disabledBuiltins = new Set<string>();
  readonly directoryStack: string[] = [];
  readonly hashed = new HashedCommands();
  readonly completions: CompletionSpecs = new BucketTable(COMPLETION_BUCKETS);
  readonly getopts = new GetoptsPosition();
  readonly console: OutputConsole = { log: new OutputLog() };
  readonly descriptorOutputs = new Map<number, Sink>();
  readonly descriptorInputs = new Map<number, StdinSource>();
  readonly connections = new Set<ShellConnection>();
  private readonly closings = new Map<object, () => void>();
  outputs: ReadonlyMap<1 | 2, Sink> = new Map();
  variables: CarriedVariables | undefined = undefined;
  readonly history = new CommandHistory();
  readonly functionLines = new Map<string, number>();
  keepsHistory = true;
  linesRead = 0;
  firstLine = 1;
  commandNumber = 0;
  startedAt: number | null = null;
  lastBuiltin: string | null = null;
  announcesExit = true;
  private givenArgumentZero: string | null = null;

  constructor(public login: boolean, readonly shellOnlyVariables: Set<string> = new Set(), private readonly parent: ShellMemory | null = null) {
    for (const [descriptor, sink] of parent?.descriptorOutputs ?? []) if (sink.kind === 'file') this.descriptorOutputs.set(descriptor, sink);
    for (const [descriptor, source] of parent?.descriptorInputs ?? []) this.descriptorInputs.set(descriptor, source);
  }

  get argumentZero(): string {
    return this.givenArgumentZero ?? (this.login ? '-bash' : 'bash');
  }

  set argumentZero(name: string) {
    this.givenArgumentZero = name;
  }

  bindArguments(positional: readonly string[]): void {
    if (this.variables !== undefined && positional.length > 0) this.variables = { ...this.variables, positional };
  }

  openDescriptions(): ReadonlySet<object> {
    return new Set<object>([...this.descriptorOutputs.values(), ...this.descriptorInputs.values()]);
  }

  outermostShellHolds(description: object): boolean {
    return this.parent?.outermostShellHolds(description) ?? this.openDescriptions().has(description);
  }

  closeConnections(): void {
    for (const connection of this.connections) connection.close();
    this.connections.clear();
    this.closeFilesExcept(new Set());
  }

  onFileClosed(description: object, act: () => void): void {
    if (this.parent?.openDescriptions().has(description)) this.parent.onFileClosed(description, act);
    else this.closings.set(description, act);
  }

  get awaitsFileClosings(): boolean {
    return this.closings.size > 0;
  }

  closeFilesExcept(held: ReadonlySet<object>): void {
    for (const [description, act] of [...this.closings]) {
      if (held.has(description)) continue;
      this.closings.delete(description);
      act();
    }
  }

  static withoutTerminal(): ShellMemory {
    const memory = new ShellMemory(true);
    memory.announcesExit = false;
    return memory;
  }
}
