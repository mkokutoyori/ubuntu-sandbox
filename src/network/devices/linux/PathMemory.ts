import { REMEMBERED_TEXTS, remembered } from '@/network/core/Remembered';

const UNDER_PROCESS_TREE = '/proc/';
const PROCESS_PATHS = 2_000;

export class PathMemory<T> {
  private readonly lasting = new Map<string, T>();
  private readonly ofProcesses = new Map<string, T>();

  constructor(private readonly compute: (path: string) => T) {}

  of(path: string): T {
    const shortLived = path.startsWith(UNDER_PROCESS_TREE);
    const memory = shortLived ? this.ofProcesses : this.lasting;
    const known = memory.get(path);
    return known !== undefined ? known : remembered(memory, path, this.compute(path), shortLived ? PROCESS_PATHS : REMEMBERED_TEXTS);
  }
}
