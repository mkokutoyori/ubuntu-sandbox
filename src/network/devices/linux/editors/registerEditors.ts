/**
 * registerEditors — bind the built-in engines to their editor names so
 * an SSH channel can open them on the server side of the wire
 * (docs/PRD-SSH-Unification.md §4bis B3).
 *
 * Each entry is a `toView()` projection over an engine that is otherwise
 * untouched: the engine still owns the buffer, the modes and every
 * filesystem effect. Adding another editor means writing its engine and
 * adding one entry here.
 */

import { NanoEngine } from './NanoEngine';
import { VimEngine } from './VimEngine';
import { viVariantFor } from './editorLaunch';
import { findPackage } from '../packages/PackageDatabase';
import { shippedCommandAt } from '../service/CriticalFiles';
import { registerFullScreenProgram } from './FullScreenPrograms';
import { editorLaunchFailure, launchedFilePath, parseEditorLaunch, withRcfiles } from './editorLaunch';
import { pagerWords, parseLessLaunch } from './lessLaunch';
import { MoreEngine, type MoreSource } from './MoreEngine';
import { parseMoreCommandLine } from './MoreCommandLine';
import { createMoreSession } from './MoreSession';
import { createLessSession } from './LessSession';
import { LessEngine, type LessSource } from './LessEngine';
import {
  createEditorSession,
  registerEditorSession,
  type EditorSession,
  type EditorSessionSeed,
  type NanoEditorView,
  type VimEditorView,
} from './EditorView';

let installed = false;

function vimSession(variant: 'vi' | 'vim', seed: EditorSessionSeed): EditorSession {
  const engine = new VimEngine(
    seed.fs, seed.filePath, seed.content, seed.isNewFile, variant, seed.owner,
    seed.initialCursorLine !== undefined ? { line: seed.initialCursorLine } : undefined,
    seed.displayName,
  );
  const view = (): VimEditorView => ({
    kind: 'vim',
    variant,
    filePath: seed.filePath,
    lines: [...engine.lines],
    cursorLine: engine.cursorLine,
    cursorCol: engine.cursorCol,
    modified: engine.modified,
    exited: engine.exited,
    savedOnExit: engine.savedOnExit,
    isReadOnly: engine.isReadOnly,
    lineNumbersShown: engine.lineNumbersShown,
    isNewFile: seed.isNewFile,
    mode: engine.mode,
    content: engine.content,
    message: engine.message,
    commandLineText: engine.commandLineText,
    searchText: engine.searchText,
    fileFormat: engine.fileFormat,
    listMode: engine.listMode,
    relativeNumbersShown: engine.relativeNumbersShown,
    colorColumn: engine.colorColumn,
    isRecordingMacro: engine.isRecordingMacro,
    recordingMacroName: engine.recordingMacroName,
    pendingBinaryWarning: engine.pendingBinaryWarning,
    pendingSubstMatch: engine.pendingSubstMatch,
    pendingSwapRecovery: engine.pendingSwapRecovery,
    isReplacing: engine.isReplacing,
    searchPromptChar: engine.searchPromptChar,
    visualAnchor: engine.visualAnchor,
    screen: engine.screen,
  });
  return {
    get view() { return view(); },
    applyKey: (key) => { engine.applyKey(key); return view(); },
    applyPaste: (text) => { engine.applyPaste(text); return view(); },
    resize: (rows, cols) => { engine.resize(rows, cols); return view(); },
    click: (row, col) => { engine.clickAt(row, col); return view(); },
    scroll: (up, count) => { engine.scrollView(up, count); return view(); },
    close: () => { if (!engine.exited) engine.applyKey({ key: 'q', ctrl: false }); },
  };
}

function nanoSession(seed: EditorSessionSeed): EditorSession {
  const engine = new NanoEngine(
    seed.fs, seed.filePath, seed.content, seed.isNewFile, false, undefined, false,
    { settings: seed.nano?.settings, start: seed.nano?.start, displayName: seed.displayName, rc: seed.nano?.rc, menuFlags: seed.nano?.menuFlags },
  );
  const view = (): NanoEditorView => ({
    kind: 'nano',
    filePath: seed.filePath,
    lines: [...engine.lines],
    cursorLine: engine.cursorLine,
    cursorCol: engine.cursorCol,
    modified: engine.modified,
    exited: engine.exited,
    savedOnExit: engine.savedOnExit,
    isReadOnly: engine.isReadOnly,
    lineNumbersShown: engine.lineNumbersShown,
    isNewFile: seed.isNewFile,
    mode: engine.mode,
    statusMessage: engine.statusMessage,
    helpText: engine.helpText,
    promptCursor: engine.promptCursor,
    saveFileName: engine.saveFileName,
    searchQuery: engine.searchQuery,
    gotoLineQuery: engine.gotoLineQuery,
    executeCommandQuery: engine.executeCommandQuery,
    readFileQuery: engine.readFileQuery,
    regexSearchEnabled: engine.regexSearchEnabled,
    replaceSearchQuery: engine.replaceSearchQuery,
    replaceWithText: engine.replaceWithText,
    pendingReplaceMatch: engine.pendingReplaceMatch,
    exitNotice: engine.exitNotice,
    screen: engine.screen,
  });
  return {
    get view() { return view(); },
    applyKey: (key) => { engine.applyKey(key); return view(); },
    applyPaste: (text) => { engine.applyPaste(text); return view(); },
    click: (row, col) => { engine.clickAt(row, col); return view(); },
    resize: (rows, cols) => { engine.resize(rows, cols); return view(); },
    scroll: (up, count) => { engine.scrollView(up, count); return view(); },
    close: () => { if (!engine.exited) engine.applyKey({ key: 'x', ctrl: true }); },
  };
}

function viVariant(fs: EditorSessionSeed['fs']): 'vi' | 'vim' {
  const chosen = shippedCommandAt('/usr/bin/vi', fs.readFile('/usr/bin/vi'));
  return chosen === null ? viVariantFor(findPackage('vim')?.installed === true) : viVariantFor(chosen === 'vim');
}

export function installDefaultEditors(): void {
  if (installed) return;
  installed = true;
  registerEditorSession('vim', (seed) => vimSession('vim', seed));
  registerEditorSession('vi', (seed) => vimSession(viVariant(seed.fs), seed));
  registerEditorSession('nano', nanoSession);

  registerFullScreenProgram({
    name: 'editor',
    parse: parseEditorLaunch,
    open: (host, parsed) => {
      const launch = withRcfiles(host.fs, parsed);
      if (editorLaunchFailure(host.fs, launch) !== null) return null;
      const filePath = launchedFilePath(host.fs, launch);
      const content = filePath === '' ? null : host.fs.readFile(filePath);
      return createEditorSession(launch.editor, {
        fs: host.fs,
        filePath,
        content: content ?? '',
        isNewFile: content === null,
        owner: host.owner,
        nano: launch.nano,
        displayName: launch.filePath,
        initialCursorLine: launch.initialCursorLine,
        initialCursorCol: launch.initialCursorCol,
      });
    },
  });

  registerFullScreenProgram({
    name: 'less',
    parse: (commandLine) => {
      const parsed = parseLessLaunch(commandLine);
      return parsed.kind === 'open' ? parsed.launch : null;
    },
    open: async (host, less) => {
      const sources: LessSource[] = [];
      if (less.piped) {
        const output = await host.runCommand(less.prefix);
        sources.push({ title: '', content: output === '' || output.endsWith('\n') ? output : `${output}\n` });
      } else if (less.files.length === 0) {
        if (!less.help) return null;
        sources.push({ title: '', content: '' });
      } else {
        for (const file of less.files) {
          const path = host.fs.resolvePath(file);
          const content = (host.fs.readError?.(path) ?? null) === null ? host.fs.readFile(path) : null;
          if (content === null) return null;
          sources.push({ title: file, content });
        }
      }
      const { rows, cols } = host.windowSize;
      if (less.quitIfOneScreen && new LessEngine(sources, less.options, rows, cols).fitsOnOneScreen()) return null;
      return createLessSession({
        sources,
        options: less.options,
        initialKeys: less.initialKeys,
        help: !less.help ? null : less.files.length === 0 && !less.piped ? 'only' : 'first',
        rows,
        cols,
      });
    },
  });

  registerFullScreenProgram({
    name: 'more',
    parse: (commandLine) => {
      const launch = pagerWords(commandLine, 'more');
      const parsed = launch === null ? null : parseMoreCommandLine(launch.words);
      if (launch === null || parsed?.kind !== 'request') return null;
      return parsed.options.files.length === 0 && !launch.piped ? null : { options: parsed.options, piped: launch.piped, prefix: launch.prefix };
    },
    open: async (host, more) => {
      const piped = more.piped ? await host.runCommand(more.prefix) : null;
      const open = (name: string): MoreSource => {
        const path = host.fs.resolvePath(name);
        const refusal = host.fs.readError?.(path) ?? null;
        if (refusal !== null) return { kind: 'refused', reason: refusal };
        if (host.fs.kindOf?.(path) === 'directory') return { kind: 'directory' };
        const text = host.fs.readFile(path);
        return text === null ? { kind: 'refused', reason: 'No such file or directory' } : { kind: 'text', text };
      };
      const engine = new MoreEngine({
        options: more.options, open, toTerminal: true, ...host.windowSize,
        standardInput: piped === null || piped === '' || piped.endsWith('\n') ? piped : `${piped}\n`,
      });
      return engine.exited ? null : createMoreSession(engine);
    },
  });
}
