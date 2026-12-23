import type { VirtualFileSystem } from '../VirtualFileSystem';
import { fullUnitName } from './DependencyGraph';

const EDIT_MARKER_START = '### Anything between here and the comment below will become the new contents of the file';
const EDIT_MARKER_END = '### Lines below this comment will be discarded';
const ETC_UNIT_DIR = '/etc/systemd/system';
const RUNTIME_UNIT_DIR = '/run/systemd/system';
const EDITOR_VARIABLES = ['SYSTEMD_EDITOR', 'EDITOR', 'VISUAL'];

export interface SystemctlEditHost {
  readonly vfs: VirtualFileSystem;
  readonly uid: number;
  unitFiles(name: string): { masked: boolean; files: ReadonlyArray<{ path: string; content: string }> } | null;
  daemonReload(): void;
}

interface EditedFile {
  readonly path: string;
  readonly temporaryPath: string;
}

export interface SystemctlEditSession {
  readonly files: readonly EditedFile[];
  conclude(): string[];
}

export const editorOf = (variable: (name: string) => string | undefined): string =>
  EDITOR_VARIABLES.map(variable).find((value) => value !== undefined && value !== '') ?? 'editor';

const directoryOf = (path: string): string => path.slice(0, path.lastIndexOf('/'));

function dropInTemplate(path: string, current: string | null, originals: ReadonlyArray<{ path: string; content: string }>): string {
  const contents = current ?? '';
  const original = originals.filter((file) => file.path !== path).map((file) => {
    const text = file.content.trim();
    return `\n\n### ${file.path}${text === '' ? '' : `\n# ${text.replace(/\n/g, '\n# ')}`}`;
  });
  return `### Editing ${path}\n${EDIT_MARKER_START}\n\n${contents}${contents.endsWith('\n') ? '' : '\n'}\n${EDIT_MARKER_END}${original.join('')}`;
}

function withoutMarkers(contents: string): string {
  const start = contents.indexOf(EDIT_MARKER_START);
  const from = start < 0 ? 0 : start + EDIT_MARKER_START.length;
  const end = contents.indexOf(EDIT_MARKER_END, from);
  return end < 0 ? contents : contents.slice(from, end).trim();
}

export function beginSystemctlEdit(args: readonly string[], host: SystemctlEditHost): SystemctlEditSession | { readonly refusal: string[] } {
  const full = args.includes('--full');
  const force = args.includes('--force') || args.includes('-f');
  const directory = args.includes('--runtime') ? RUNTIME_UNIT_DIR : ETC_UNIT_DIR;
  const names = args.filter((word) => !word.startsWith('-')).map(fullUnitName);
  if (names.length === 0) return { refusal: ['Too few arguments.'] };
  const { vfs } = host;
  const files: EditedFile[] = [];
  const texts = new Map<string, string>();
  for (const name of names) {
    const found = host.unitFiles(name);
    if (found?.masked === true) return { refusal: [`Cannot edit ${name}: unit is masked.`] };
    if (found === null && !force) {
      return { refusal: [`No files found for ${name}.`, `Run 'systemctl edit --force --full ${name}' to create a new unit.`] };
    }
    const path = `${directory}/${name}${full ? '' : '.d/override.conf'}`;
    if (host.uid !== 0) return { refusal: [`Failed to create directories for "${path}": Permission denied`] };
    const temporaryPath = `${directoryOf(path)}/.#${path.slice(path.lastIndexOf('/') + 1)}${Math.random().toString(16).slice(2, 18).padEnd(16, '0')}`;
    files.push({ path, temporaryPath });
    texts.set(temporaryPath, full ? found?.files[0]?.content ?? '' : dropInTemplate(path, vfs.readFile(path), found?.files ?? []));
  }
  for (const [path, text] of texts) {
    vfs.mkdirp(directoryOf(path), 0o755, 0, 0);
    vfs.writeFile(path, text, 0, 0, 0o022);
  }
  return {
    files,
    conclude: () => {
      const told: string[] = [];
      for (const { path, temporaryPath } of files) {
        const contents = withoutMarkers(vfs.readFile(temporaryPath) ?? '');
        if (contents === '') told.push(`Editing "${path}" canceled: temporary file is empty.`);
        else vfs.writeFile(path, contents, 0, 0, 0o022);
        vfs.deleteFile(temporaryPath);
        if (!full) vfs.rmdir(directoryOf(path));
      }
      if (!args.includes('--no-reload')) host.daemonReload();
      return told;
    },
  };
}
