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

  constructor(readonly login: boolean, readonly shellOnlyVariables: Set<string> = new Set()) {}

  closeConnections(): void {
    for (const connection of this.connections) connection.close();
    this.connections.clear();
  }

  static withoutTerminal(): ShellMemory {
    const memory = new ShellMemory(true);
    memory.announcesExit = false;
    return memory;
  }
}
