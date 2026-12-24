/*
 * Probe — the completion popup opens on TYPING, the way an IDE does (JetBrains), not on the mere position of the caret. Reported: the popup appeared
 * when the caret was moved into a word with the arrows or the mouse. Measured before the fix: the popup was a pure function of (line, caret), so any
 * caret standing after the start of a word showed it — after a click, after ArrowLeft, after a Backspace on a closed popup, after an accepted item.
 * The rules now: a typed identifier character or a dot opens it; a Backspace keeps it as it is and refilters; a caret move, a space or a punctuation
 * mark, Escape, an accepted item, Tab completion, history recall and a paste close it; Ctrl+Space forces it. Enter inserts the chosen item before
 * the caret and keeps what follows; Tab replaces the whole word (JetBrains: Enter = insert, Tab = replace); a click on an item accepts it.
 * Discriminated with git stash of src: 7 of 13 fall before the fix. Six pass either way: the five WITNESS cases (typing opens it, a space closes
 * it, Backspace keeps an open popup open, Escape then typing reopens it, Tab replaces the word), which describe what the old function of
 * (line, caret) already got right, and "typing after a caret move opens it again", a non-regression case the old code passed because the caret
 * sat inside a word.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import type { ISubShell } from '@/terminal/subshells/ISubShell';
import type { CompletionItem } from '@/terminal/completion/sql/types';
import type { CompletionPopup } from '@/terminal/sessions/TerminalSession';

type Handle = {
  handleKey(e: { key: string; ctrlKey?: boolean; shiftKey?: boolean; altKey?: boolean; metaKey?: boolean }): boolean;
  setInputBuf(v: string): void;
  getInputBuf(): string;
  getCompletionPopup(): CompletionPopup | null;
  acceptCompletionItem(index: number): boolean;
  setGhostTextEnabled(v: boolean): void;
  setCaret(position: number | null): void;
  caret: number | null;
  activeSubShell: ISubShell | null;
};

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  Logger.reset();
});

const ITEMS: CompletionItem[] = [
  { text: 'SALARY', kind: 'column', detail: 'NUMBER' },
  { text: 'SALES', kind: 'table' },
];

function sub(): ISubShell {
  return {
    kind: 'sqlplus', connection: 'subshell', getPrompt: () => 'SQL> ', handleKey: () => false,
    processLine: () => ({ output: [], exit: false, prompt: 'SQL> ' }), dispose: () => undefined,
    getCompletions: () => ['SALARY', 'SALES'],
    completionStart: (line, cursor = line.length) => Math.max(line.lastIndexOf(' ', cursor - 1), line.lastIndexOf('.', cursor - 1)) + 1,
    getCompletionItems: () => ITEMS,
    completionEnd: (line, cursor = line.length) => cursor + (/^\w*/.exec(line.slice(cursor))?.[0].length ?? 0),
  };
}

function session(): Handle {
  const s = new LinuxTerminalSession('t1', new LinuxPC('linux-pc', 'PC1')) as unknown as Handle;
  s.activeSubShell = sub();
  s.setGhostTextEnabled(true);
  return s;
}

const key = (name: string, extra: object = {}) => ({ key: name, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...extra });

function type(s: Handle, text: string): void {
  for (const char of text) {
    s.handleKey(key(char));
    const line = s.getInputBuf();
    const at = s.caret ?? line.length;
    s.setInputBuf(line.slice(0, at) + char + line.slice(at));
    s.setCaret(at + 1);
  }
}

function backspace(s: Handle): void {
  s.handleKey(key('Backspace'));
  const line = s.getInputBuf();
  const at = s.caret ?? line.length;
  s.setInputBuf(line.slice(0, at - 1) + line.slice(at));
  s.setCaret(at - 1);
}

function moveCaret(s: Handle, position: number): void {
  s.handleKey(key('ArrowLeft'));
  s.setCaret(position);
}

describe('the popup opens on typing, never on a caret move', () => {
  it('WITNESS: typing a word opens it', () => {
    const s = session();
    type(s, 'SELECT sa');
    expect(s.getCompletionPopup()?.items.map((item) => item.text)).toEqual(['SALARY', 'SALES']);
  });
  it('WITNESS: typing a space closes it', () => {
    const s = session();
    type(s, 'SELECT sa ');
    expect(s.getCompletionPopup()).toBeNull();
  });
  it('moving the caret back into the word closes it', () => {
    const s = session();
    type(s, 'SELECT sal');
    moveCaret(s, 9);
    expect(s.getCompletionPopup()).toBeNull();
  });
  it('a click that puts the caret inside a word does not open it', () => {
    const s = session();
    type(s, 'SELECT sa FROM t ');
    s.setCaret(9);
    expect(s.getCompletionPopup()).toBeNull();
  });
  it('typing after a caret move opens it again', () => {
    const s = session();
    type(s, 'SELECT s FROM t ');
    s.setCaret(8);
    type(s, 'a');
    expect(s.getCompletionPopup()).toMatchObject({ start: 7 });
  });
  it('WITNESS: Backspace keeps an open popup open', () => {
    const s = session();
    type(s, 'SELECT sal');
    backspace(s);
    expect(s.getCompletionPopup()).not.toBeNull();
  });
  it('Backspace does not open a closed popup', () => {
    const s = session();
    type(s, 'SELECT sa ');
    backspace(s);
    expect(s.getCompletionPopup()).toBeNull();
  });
  it('WITNESS: Escape closes it and typing reopens it', () => {
    const s = session();
    type(s, 'SELECT sa');
    s.handleKey(key('Escape'));
    expect(s.getCompletionPopup()).toBeNull();
    type(s, 'l');
    expect(s.getCompletionPopup()).not.toBeNull();
  });
  it('an accepted item closes it', () => {
    const s = session();
    type(s, 'SELECT sa');
    s.handleKey(key('Tab'));
    expect(s.getInputBuf()).toBe('SELECT SALARY');
    expect(s.getCompletionPopup()).toBeNull();
  });
  it('Ctrl+Space opens it, a caret move closes it', () => {
    const s = session();
    type(s, 'SELECT ');
    s.handleKey(key(' ', { ctrlKey: true }));
    expect(s.getCompletionPopup()?.items.length).toBe(2);
    moveCaret(s, 6);
    expect(s.getCompletionPopup()).toBeNull();
  });
});

describe('accepting an item, JetBrains style', () => {
  function typedInside(): Handle {
    const s = session();
    type(s, 'SELECT sXX FROM e ');
    s.setCaret(8);
    type(s, 'al');
    return s;
  }
  it('Enter inserts the item before the caret and keeps what follows', () => {
    const s = typedInside();
    s.handleKey(key('ArrowDown'));
    s.handleKey(key('Enter'));
    expect(s.getInputBuf()).toBe('SELECT SALARYXX FROM e ');
    expect(s.caret).toBe(13);
  });
  it('WITNESS: Tab replaces the whole word', () => {
    const s = typedInside();
    s.handleKey(key('Tab'));
    expect(s.getInputBuf()).toBe('SELECT SALARY FROM e ');
    expect(s.caret).toBe(13);
  });
  it('a click on an item accepts it', () => {
    const s = session();
    type(s, 'SELECT sa');
    expect(s.acceptCompletionItem(1)).toBe(true);
    expect(s.getInputBuf()).toBe('SELECT SALES');
    expect(s.getCompletionPopup()).toBeNull();
  });
});
