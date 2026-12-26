import { KUP_ERRORS, oracleError } from '../OracleConfig';
import type { OutputChoice } from './AccessParameters';
import { cartridgeFailure } from './CartridgeFailure';
import type { ExternalDefinition } from './ExternalDefinition';
import type { ExternalTableHost } from './ExternalTableHost';

export interface DataFile {
  readonly name: string;
  readonly path: string;
  readonly content: string;
}

export function pathIn(host: ExternalTableHost, directory: string, file: string): string {
  return `${(host.directoryPath(directory) ?? '').replace(/\/+$/, '')}/${file}`;
}

export function openDataFiles(host: ExternalTableHost, definition: ExternalDefinition, named: 'NAME' | 'PATH' = 'NAME'): DataFile[] {
  return definition.locations.map(({ directory, file }) => {
    const home = directory ?? definition.defaultDirectory ?? '';
    const path = pathIn(host, home, file);
    const content = host.readFile(path);
    if (content === null) throw cartridgeFailure('ODCIEXTTABLEOPEN', oracleError(KUP_ERRORS.FILE_NOT_FOUND, file, named === 'PATH' ? host.directoryPath(home) ?? home : home));
    return { name: file, path, content };
  });
}

export class ServerFile {
  constructor(private readonly host: ExternalTableHost, readonly name: string, private readonly path: string) {}

  append(content: string): void {
    this.host.writeFile(this.path, `${this.host.readFile(this.path) ?? ''}${content}`);
  }

  replace(content: string): void {
    this.host.writeFile(this.path, content);
  }
}

export function outputFile(host: ExternalTableHost, defaultDirectory: string | null, choice: OutputChoice, tableName: string, extension: string): ServerFile | null {
  if (choice === 'NONE') return null;
  const directory = choice?.directory ?? defaultDirectory;
  if (directory === null) throw cartridgeFailure('ODCIEXTTABLEOPEN', KUP_ERRORS.NO_LOG_DIRECTORY);
  if (!host.mayWrite(directory)) throw cartridgeFailure('ODCIEXTTABLEOPEN', oracleError(KUP_ERRORS.NO_WRITE_ACCESS, directory));
  const name = choice?.name ?? `${tableName}_${host.serverProcess}.${extension}`;
  return new ServerFile(host, name, pathIn(host, directory, name));
}

const two = (value: number): string => String(value).padStart(2, '0');

export function openingLines(host: ExternalTableHost): string[] {
  const now = host.now();
  const day = `${two(now.getMonth() + 1)}/${two(now.getDate())}/${two(now.getFullYear() % 100)}`;
  return ['', '', ` LOG file opened at ${day} ${two(now.getHours())}:${two(now.getMinutes())}:${two(now.getSeconds())}`, ''];
}
