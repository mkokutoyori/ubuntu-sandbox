import type { IEnvironmentProvider, IFileSystemProvider } from '@/powershell/providers/PSProviders';
import { programFileVersion } from '@/network/devices/windows/WinPrograms';
import { wildcardMatches } from '@/powershell/runtime/PSWildcard';

const DEFAULT_PATHEXT = '.COM;.EXE;.BAT;.CMD';

export interface ApplicationFile {
  readonly name: string;
  readonly path: string;
  readonly version: string;
}

const entriesOf = (list: string): string[] => list.split(';').map(entry => entry.trim()).filter(entry => entry !== '');

export function applicationsOnPath(fs: IFileSystemProvider, environment: IEnvironmentProvider): ApplicationFile[] {
  const extensions = entriesOf((environment.get('PATHEXT') ?? DEFAULT_PATHEXT).toLowerCase());
  const isApplication = (name: string): boolean => extensions.some(extension => name.toLowerCase().endsWith(extension));
  const osVersion = environment.osVersion?.() ?? '';
  return entriesOf(environment.get('PATH') ?? '')
    .map(directory => directory.replace(/\\+$/, ''))
    .filter(directory => fs.exists(directory) && fs.isDirectory(directory))
    .flatMap(directory => fs.listDir(directory)
      .filter(entry => !entry.isDirectory && isApplication(entry.name))
      .map(entry => ({ name: entry.name, path: `${directory}\\${entry.name}`, version: programFileVersion(`${directory}\\${entry.name}`, osVersion) })));
}

export function applicationAnswers(application: ApplicationFile, asked: string): boolean {
  const name = application.name.toLowerCase();
  const pattern = asked.toLowerCase();
  return wildcardMatches(pattern, name) || name.slice(0, name.lastIndexOf('.')) === pattern;
}
