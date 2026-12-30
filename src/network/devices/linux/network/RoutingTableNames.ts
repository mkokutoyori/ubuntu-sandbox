import { strtolWhole } from '@/network/core/CRuntime';

const TABLES_FILE = '/etc/iproute2/rt_tables';
const TABLES_DIRECTORY = '/etc/iproute2/rt_tables.d';
const BUILT_IN: readonly (readonly [number, string])[] = [[255, 'local'], [254, 'main'], [253, 'default']];
const HIGHEST_TABLE = 0xffffffff;

export interface RoutingTableFiles {
  readFile(path: string): string | null;
  listDirectory(path: string): readonly { readonly name: string }[] | null;
}

function entriesOf(text: string | null): (readonly [number, string])[] {
  const entries: (readonly [number, string])[] = [];
  for (const line of (text ?? '').split('\n').map((raw) => raw.replace(/^[ \t]+/, ''))) {
    if (line === '' || line.startsWith('#')) continue;
    const pair = /^(0x[0-9a-fA-F]+|[+-]?\d+)\s+(\S+)\s*(#.*)?$/.exec(line);
    if (pair === null) break;
    const id = Number(pair[1]);
    if (id >= 0) entries.push([id, pair[2]]);
  }
  return entries;
}

export class RoutingTableNames {
  private constructor(private readonly entries: readonly (readonly [number, string])[]) {}

  static readonly builtIn = new RoutingTableNames(BUILT_IN);

  static readFrom(files: RoutingTableFiles): RoutingTableNames {
    const dropIns = (files.listDirectory(TABLES_DIRECTORY) ?? []).map(({ name }) => name).filter((name) => name.length > 5 && !name.startsWith('.') && name.endsWith('.conf'));
    const paths = [TABLES_FILE, ...dropIns.map((name) => `${TABLES_DIRECTORY}/${name}`)];
    return new RoutingTableNames([...paths.flatMap((path) => entriesOf(files.readFile(path))).reverse(), ...BUILT_IN]);
  }

  nameOf(id: number): string {
    return this.entries.find(([known]) => known === id)?.[1] ?? String(id);
  }

  idOf(text: string): number | null {
    const named = this.entries.find(([, name]) => name === text);
    if (named !== undefined) return named[0];
    const id = strtolWhole(text, 0);
    return id === null || id < 0 || id > HIGHEST_TABLE ? null : id;
  }
}
