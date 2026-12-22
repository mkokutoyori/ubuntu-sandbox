import type { MoreEngine } from './MoreEngine';
import type { EditorSession, LessEditorView } from './EditorView';

export function createMoreSession(engine: MoreEngine): EditorSession {
  const view = (): LessEditorView => ({
    kind: 'less',
    filePath: '',
    lines: [],
    cursorLine: 0,
    cursorCol: 0,
    modified: false,
    exited: engine.exited,
    savedOnExit: false,
    isReadOnly: true,
    lineNumbersShown: false,
    isNewFile: false,
    screen: engine.screen,
    exitNotice: engine.transcript,
  });
  return {
    get view() { return view(); },
    applyKey: (key) => { engine.applyKey(key); return view(); },
    resize: (rows, cols) => { engine.resize(rows, cols); return view(); },
    close: () => undefined,
  };
}
