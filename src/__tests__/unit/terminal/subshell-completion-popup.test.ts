/*
 * Sonde — la fenetre de completion (type IDE) d'un sous-shell : opt-in comme le ghost (bouton ampoule), alimentee par `getCompletionItems`
 * du sous-shell actif. ArrowDown/ArrowUp deplacent la selection, Tab accepte l'element (ou le premier), Enter accepte seulement si l'on a
 * navigue (sinon la ligne part), Escape ferme, Ctrl+Espace ouvre sur une saisie vide. L'acceptation remplace le mot en cours a `start`.
 * Discrimine par `git stash push -u -- src/terminal src/shell src/components` : les 6 cas tombent (getCompletionPopup n'existe pas) ;
 * le TEMOIN « popup desactive » ne depend pas de la nouveaute cote resultat observable (null) et passerait sur un stub.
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
  setGhostTextEnabled(v: boolean): void;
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
    completionStart: (line) => line.lastIndexOf(' ') + 1,
    getCompletionItems: () => ITEMS,
  };
}

function session(enabled = true): Handle {
  const s = new LinuxTerminalSession('t1', new LinuxPC('linux-pc', 'PC1')) as unknown as Handle;
  s.activeSubShell = sub();
  s.setGhostTextEnabled(enabled);
  return s;
}

const key = (name: string, extra: object = {}) => ({ key: name, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...extra });

describe('completion popup in a sub-shell', () => {
  it('WITNESS: stays closed when the opt-in is off', () => {
    const s = session(false);
    s.setInputBuf('SELECT sa');
    expect(s.getCompletionPopup()).toBeNull();
  });
  it('lists the items of the active sub-shell with no selection', () => {
    const s = session();
    s.setInputBuf('SELECT sa');
    expect(s.getCompletionPopup()).toMatchObject({ selected: -1, start: 7 });
    expect(s.getCompletionPopup()?.items.map((item) => item.text)).toEqual(['SALARY', 'SALES']);
  });
  it('ArrowDown moves the selection and Enter then accepts it', () => {
    const s = session();
    s.setInputBuf('SELECT sa');
    s.handleKey(key('ArrowDown'));
    s.handleKey(key('ArrowDown'));
    expect(s.getCompletionPopup()?.selected).toBe(1);
    s.handleKey(key('Enter'));
    expect(s.getInputBuf()).toBe('SELECT SALES');
  });
  it('Tab accepts the first item when nothing is selected', () => {
    const s = session();
    s.setInputBuf('SELECT sa');
    s.handleKey(key('Tab'));
    expect(s.getInputBuf()).toBe('SELECT SALARY');
  });
  it('Escape closes the popup for that line', () => {
    const s = session();
    s.setInputBuf('SELECT sa');
    s.handleKey(key('Escape'));
    expect(s.getCompletionPopup()).toBeNull();
  });
  it('Ctrl+Space opens it on an empty word', () => {
    const s = session();
    s.setInputBuf('SELECT ');
    expect(s.getCompletionPopup()).toBeNull();
    s.handleKey(key(' ', { ctrlKey: true }));
    expect(s.getCompletionPopup()?.items.length).toBe(2);
  });
});
