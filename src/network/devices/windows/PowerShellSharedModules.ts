import { SHARED_MODULES_FOLDER } from './PowerShellHomeModules';

const SHIPPED = './modules/';
const SHIPPED_FILES = import.meta.glob('./modules/**/*', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

const MODULE_FILES: ReadonlyArray<readonly [path: string, content: string]> = Object.entries(SHIPPED_FILES)
  .map(([file, content]) => [`${SHARED_MODULES_FOLDER}\\${file.slice(SHIPPED.length).replace(/\//g, '\\')}`, content] as const);

export function sharedModuleFiles(): ReadonlyArray<readonly [path: string, content: string]> {
  return MODULE_FILES;
}
