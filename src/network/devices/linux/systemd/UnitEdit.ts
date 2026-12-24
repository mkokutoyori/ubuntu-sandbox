export interface UnitEditHost {
  resolveUnit(name: string): string;
  unitFiles(name: string): { masked: boolean; files: ReadonlyArray<{ path: string; content: string }> } | null;
  exists(path: string): boolean;
  read(path: string): string | null;
  write(path: string, content: string): string | null;
  makeParents(path: string): string | null;
  rename(from: string, to: string): string | null;
  unlink(path: string): void;
  removeDirectoryIfEmpty(path: string): void;
  randomHex(digits: number): string;
  daemonReload(): void;
}

export interface UnitEditRequest {
  readonly names: readonly string[];
  readonly full: boolean;
  readonly force: boolean;
  readonly runtime: boolean;
  readonly noReload: boolean;
}

export interface EditedUnitFile {
  readonly original: string;
  readonly temporary: string;
}

export interface UnitEditSession {
  readonly request: UnitEditRequest;
  readonly files: readonly EditedUnitFile[];
}

const EDITOR_VARIABLES = ['SYSTEMD_EDITOR', 'EDITOR', 'VISUAL'];

export function unitEditorWords(environment: (name: string) => string | undefined): string[] {
  const chosen = EDITOR_VARIABLES.map(environment).find((value) => value !== undefined) ?? '';
  const words = chosen.split(/[ \t\n\r]+/).filter((word) => word !== '');
  return words.length === 0 ? ['nano'] : words;
}

export type FullScreenEditor = 'nano' | 'vi' | 'vim';

export const isFullScreenEditor = (word: string): boolean => fullScreenEditor(word) !== null;

export function fullScreenEditor(word: string): FullScreenEditor | null {
  const program = word.slice(word.lastIndexOf('/') + 1);
  return program === 'nano' || program === 'vi' || program === 'vim' ? program : null;
}

export type UnitEditOpening = { readonly session: UnitEditSession } | { readonly messages: readonly string[] };

const MARKER_START = '### Anything between here and the comment below will become the new contents of the file';
const MARKER_END = '### Lines below this comment will be discarded';
const PERSISTENT_CONFIG = '/etc/systemd/system';
const RUNTIME_CONFIG = '/run/systemd/system';
const OVERRIDE_SUFFIX = '.d/override.conf';

class EditRefusal extends Error {
  constructor(readonly messages: readonly string[]) { super(messages.join('\n')); }
}

const directoryOf = (path: string): string => path.slice(0, path.lastIndexOf('/'));
const strstrip = (text: string): string => text.replace(/^[ \t\n\r]+|[ \t\n\r]+$/g, '');

export function parseUnitEditArguments(args: readonly string[]): UnitEditRequest | null {
  const words = args.filter((arg) => !arg.startsWith('-'));
  if (words[0] !== 'edit') return null;
  const has = (option: string): boolean => args.includes(option);
  return { names: words.slice(1), full: has('--full') || has('-l'), force: has('--force') || has('-f'), runtime: has('--runtime'), noReload: has('--no-reload') };
}

export function openUnitEdit(request: UnitEditRequest, host: UnitEditHost): UnitEditOpening {
  const files: EditedUnitFile[] = [];
  try {
    if (request.names.length === 0) throw new EditRefusal(['Too few arguments.']);
    const units = request.names.map((name) => host.resolveUnit(name));
    for (const unit of units) {
      if (host.unitFiles(unit)?.masked === true) throw new EditRefusal([`Cannot edit ${unit}: unit is masked.`]);
    }
    for (const unit of units) files.push(prepareUnit(unit, request, host));
    return { session: { request, files } };
  } catch (error) {
    if (!(error instanceof EditRefusal)) throw error;
    return { messages: error.messages };
  }
}

function prepareUnit(unit: string, request: UnitEditRequest, host: UnitEditHost): EditedUnitFile {
  const known = host.unitFiles(unit)?.files ?? [];
  if (known.length === 0) {
    if (!request.force) {
      throw new EditRefusal([`No files found for ${unit}.`, `Run 'systemctl edit --force --full ${unit}' to create a new unit.`]);
    }
    return prepareFile(fileToEdit(request.full ? unit : unit + OVERRIDE_SUFFIX, request, host), null, host);
  }
  if (request.full) return prepareFile(fileToEdit(unit, request, host), known[0].content, host);
  const original = fileToEdit(unit + OVERRIDE_SUFFIX, request, host);
  return prepareFile(original, overrideTemplate(original, host.read(original), known), host);
}

function fileToEdit(name: string, request: UnitEditRequest, host: UnitEditHost): string {
  const persistent = `${PERSISTENT_CONFIG}/${name}`;
  if (!request.runtime) return persistent;
  const runtime = `${RUNTIME_CONFIG}/${name}`;
  if (host.exists(persistent)) throw new EditRefusal([`Refusing to create "${runtime}" because it would be overridden by "${persistent}" anyway.`]);
  return runtime;
}

function overrideTemplate(original: string, current: string | null, sources: ReadonlyArray<{ path: string; content: string }>): string {
  const contents = current ?? '';
  const quoted = sources.filter(({ path }) => path !== original).map(({ path, content }) => (
    `\n\n### ${path}${content === '' ? '' : `\n# ${strstrip(content).replace(/\n/g, '\n# ')}`}`));
  return `### Editing ${original}\n${MARKER_START}\n\n${contents}${contents.endsWith('\n') ? '' : '\n'}\n${MARKER_END}${quoted.join('')}`;
}

function prepareFile(original: string, content: string | null, host: UnitEditHost): EditedUnitFile {
  const temporary = `${directoryOf(original)}/.#${original.slice(original.lastIndexOf('/') + 1)}${host.randomHex(16)}`;
  const unreachable = host.makeParents(original);
  if (unreachable !== null) throw new EditRefusal([`Failed to create directories for "${original}": ${unreachable}`]);
  if (content === null) return { original, temporary };
  const unwritable = host.write(temporary, content);
  if (unwritable !== null) throw new EditRefusal([`Failed to open "${temporary}": ${unwritable}`]);
  return { original, temporary };
}

function betweenMarkers(contents: string): string {
  const startMarker = contents.indexOf(MARKER_START);
  const from = startMarker < 0 ? 0 : startMarker + MARKER_START.length;
  const endMarker = contents.indexOf(MARKER_END, from);
  const kept = contents.slice(from, endMarker < 0 ? undefined : endMarker);
  const unchanged = endMarker < 0 && !/[ \t\n\r]$/.test(kept);
  return unchanged ? contents : strstrip(kept);
}

export function closeUnitEdit({ request, files }: UnitEditSession, host: UnitEditHost): { messages: string[]; exitCode: number } {
  const messages: string[] = [];
  let exitCode = 0;
  for (const { original, temporary } of files) {
    const contents = host.read(temporary);
    if (contents === null) {
      messages.push(`Failed to read temporary file "${temporary}": No such file or directory`);
      continue;
    }
    const kept = betweenMarkers(contents);
    if (kept !== contents) host.write(temporary, kept);
    if (kept === '') {
      messages.push(`Editing "${original}" canceled: temporary file is empty.`);
      continue;
    }
    const refused = host.rename(temporary, original);
    if (refused !== null) {
      messages.push(`Failed to rename "${temporary}" to "${original}": ${refused}`);
      exitCode = 1;
      break;
    }
  }
  if (exitCode === 0 && !request.noReload) host.daemonReload();
  discard(files, request, host);
  return { messages, exitCode };
}

function discard(files: readonly EditedUnitFile[], request: UnitEditRequest, host: UnitEditHost): void {
  for (const { original, temporary } of files) {
    host.unlink(temporary);
    if (!request.full) host.removeDirectoryIfEmpty(directoryOf(original));
  }
}
