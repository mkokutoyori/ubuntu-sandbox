import { BucketTable, HASHED_COMMAND_BUCKETS } from './BucketTable';

interface HashedCommand {
  readonly path: string;
  hits: number;
}

export class HashedCommands {
  private readonly commands = new BucketTable<HashedCommand>(HASHED_COMMAND_BUCKETS);
  private everUsed = false;
  private revision = 0;
  private searched = '';

  under(environment: { get(name: string): string | undefined; pathRevision(): number }): this {
    const revision = environment.pathRevision();
    if (revision > this.revision) this.commands.clear();
    this.revision = revision;
    return this.searching(environment.get('PATH') ?? '');
  }

  searching(path: string): this {
    if (this.searched !== path) this.commands.clear();
    this.searched = path;
    return this;
  }

  remember(name: string, path: string, hits = 0): void {
    this.everUsed = true;
    this.commands.set(name, { path, hits });
  }

  use(name: string): string | undefined {
    const known = this.commands.get(name);
    if (known === undefined) return undefined;
    known.hits++;
    return known.path;
  }

  pathOf(name: string): string | undefined {
    return this.commands.get(name)?.path;
  }

  forget(name: string): boolean {
    return this.commands.delete(name) || !this.everUsed;
  }

  clear(): void {
    this.commands.clear();
  }

  entries(): ReadonlyArray<{ readonly name: string; readonly path: string; readonly hits: number }> {
    return [...this.commands].map(([name, { path, hits }]) => ({ name, path, hits }));
  }
}
