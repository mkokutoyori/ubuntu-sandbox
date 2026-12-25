import type { VirtualFileSystem } from '../VirtualFileSystem';

export const INIT_DIRECTORY = '/etc/init.d';
export const RC_DIRECTORIES: readonly string[] = ['0', '1', '2', '3', '4', '5', '6', 'S'].map((level) => `/etc/rc${level}.d`);
const TOGGLED_LEVEL = /^[S2345]$/;

export const initScriptPath = (name: string): string => `${INIT_DIRECTORY}/${name}`;
const rcDirectory = (level: string): string => `/etc/rc${level}.d`;

export type ToggleAction = 'enable' | 'disable';

export interface DefaultLevels {
  readonly start: readonly string[];
  readonly stop: readonly string[];
}

export function defaultLevels(script: string): DefaultLevels {
  const levels = { start: [] as string[], stop: [] as string[] };
  let inside = false;
  for (const line of script.split('\n')) {
    if (/^### BEGIN INIT INFO\s*$/.test(line)) inside = true;
    else if (/^### END INIT INFO\s*$/.test(line)) break;
    else if (inside) {
      const declared = /^# Default-(Start|Stop):\s*(\S?.*)$/.exec(line);
      if (declared !== null) levels[declared[1] === 'Start' ? 'start' : 'stop'] = declared[2].split(/\s+/).filter(Boolean);
    }
  }
  return levels;
}

export class RcLinks {
  constructor(private readonly vfs: VirtualFileSystem) {}

  of(name: string, directories: readonly string[] = RC_DIRECTORIES): string[] {
    return directories.flatMap((directory) => (this.vfs.listDirectory(directory) ?? [])
      .map((entry) => entry.name)
      .filter((link) => /^[SK]\d\d/.test(link) && link.slice(3) === name)
      .sort()
      .map((link) => `${directory}/${link}`));
  }

  create(name: string, levels: DefaultLevels, start: 'S' | 'K' = 'S'): void {
    for (const level of levels.start) this.link(level, `${start}01${name}`, name);
    for (const level of levels.stop) this.link(level, `K01${name}`, name);
  }

  remove(name: string): void {
    for (const link of this.of(name)) if (this.vfs.removalRefusal(link) === null) this.vfs.deleteFile(link);
  }

  toggled(name: string, action: ToggleAction, levels: readonly string[]): Array<{ readonly from: string; readonly to: string }> {
    const [current, wanted] = action === 'disable' ? ['S', 'K'] : ['K', 'S'];
    return this.of(name, levels.filter(isToggledLevel).map(rcDirectory)).map((from) => {
      const at = from.lastIndexOf('/') + 1;
      return { from, to: from[at] === current ? `${from.slice(0, at)}${wanted}${from.slice(at + 1)}` : from };
    });
  }

  private link(level: string, link: string, name: string): void {
    const directory = rcDirectory(level);
    this.vfs.mkdirp(directory, 0o755, 0, 0);
    this.vfs.createSymlink(`${directory}/${link}`, `../init.d/${name}`, 0, 0);
  }
}

export function isToggledLevel(level: string): boolean {
  return TOGGLED_LEVEL.test(level);
}
