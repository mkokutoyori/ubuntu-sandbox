/*
 * Sonde — l'apercu en ligne (ghost) dans les sous-shells. Le ghost (opt-in par terminal, bouton du terminal) n'etait calcule que pour le shell racine :
 * `computeGhostSuggestion` rendait null des qu'un sous-shell (SQL*Plus, RMAN) etait actif, et le champ de saisie du sous-shell ne l'affichait pas.
 * Maintenant le sous-shell actif fournit ses candidats (`getCompletions`), l'apercu est le reste du candidat UNIQUE, et ArrowRight / acceptGhost
 * l'ajoutent au tampon du sous-shell (pas au tampon du shell racine). Meme regle que le shell racine : ambigu, ligne vide, ghost desactive -> rien.
 *
 * Discrimine par `git stash push -u -- src/terminal src/database src/components src/adapters` : 3 des 7 cas tombent (ghost du candidat unique, SQL*Plus, RMAN) ; passent avant
 * comme apres quatre cas qui ne dependent pas de la nouveaute : ligne vide, TEMOIN ghost desactive, TEMOIN candidat ambigu (l'ancien code ne montrait rien non plus) et Tab.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import type { ISubShell } from '@/terminal/subshells/ISubShell';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';
import { DbId } from '@/terminal/subshells/rman/values/DbId';
import { ok } from '@/terminal/subshells/rman/core/Result';

type SessionHandle = {
  handleKey(e: { key: string; ctrlKey?: boolean; shiftKey?: boolean }): boolean;
  setInputBuf(v: string): void;
  getInputBuf(): string;
  getGhostSuggestion(): string | null;
  acceptGhost(): boolean;
  setGhostTextEnabled(v: boolean): void;
  activeSubShell: ISubShell | null;
  input: string;
};

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  resetAllOracleInstances();
  Logger.reset();
});

function sessionWith(sub: ISubShell, ghost = true): SessionHandle {
  const pc = new LinuxPC('linux-pc', 'PC1');
  const s = new LinuxTerminalSession('t1', pc) as unknown as SessionHandle;
  s.activeSubShell = sub;
  s.setGhostTextEnabled(ghost);
  return s;
}

function fakeSubShell(candidates: string[]): ISubShell {
  return {
    kind: 'sqlplus', connection: 'subshell', getPrompt: () => 'SQL> ', handleKey: () => false,
    processLine: () => ({ output: [], exit: false, prompt: 'SQL> ' }), dispose: () => undefined,
    getCompletions: () => candidates,
  };
}

describe('ghost suggestion inside a sub-shell', () => {
  it('shows the rest of the unique candidate and acceptGhost completes the sub-shell buffer', () => {
    const s = sessionWith(fakeSubShell(['SELECT']));
    s.setInputBuf('SEL');
    expect(s.getGhostSuggestion()).toBe('ECT');
    expect(s.acceptGhost()).toBe(true);
    expect(s.getInputBuf()).toBe('SELECT');
    expect(s.input).toBe('');
  });

  it('shows nothing for an empty line', () => {
    const s = sessionWith(fakeSubShell(['SELECT']));
    s.setInputBuf('');
    expect(s.getGhostSuggestion()).toBeNull();
  });

  it('TEMOIN — shows nothing when several candidates fit', () => {
    const s = sessionWith(fakeSubShell(['SELECT', 'SET']));
    s.setInputBuf('SE');
    expect(s.getGhostSuggestion()).toBeNull();
  });

  it('TEMOIN — shows nothing while the terminal has not opted in', () => {
    const s = sessionWith(fakeSubShell(['SELECT']), false);
    s.setInputBuf('SEL');
    expect(s.getGhostSuggestion()).toBeNull();
  });

  it('SQL*Plus previews a table name read from the database', () => {
    const server = new LinuxServer('linux-server', 'ghost-sql', 100, 100);
    const { subShell } = SqlPlusSubShell.create(server, ['/', 'as', 'sysdba']);
    subShell.processLine('CREATE TABLE employees (id NUMBER);');
    const s = sessionWith(subShell);
    s.setInputBuf('SELECT * FROM employ');
    expect(s.getGhostSuggestion()).toBe('EES');
    s.setInputBuf('desc v$versi');
    expect(s.getGhostSuggestion()).toBe('ON');
  });

  it('RMAN previews a command and a tablespace', () => {
    const { subShell } = ReactiveRmanSubShell.fromContext([], {
      dbId: DbId.DEFAULT, dbName: 'ORCL',
      vfs: { writeFile: () => ok(undefined), readFile: () => ok(new Uint8Array(0)), fileExists: () => true, deleteFile: () => ok(undefined), availableBytes: () => 1e10 },
      getDatafiles: () => [{ fileNo: 4, path: '/u01/users01.dbf', sizeBytes: 1, tablespace: 'USERS' }],
      getSpfileParam: () => undefined,
    });
    const s = sessionWith(subShell);
    s.setInputBuf('crossc');
    expect(s.getGhostSuggestion()).toBe('HECK');
    s.setInputBuf('BACKUP TABLESPACE us');
    expect(s.getGhostSuggestion()).toBe('ERS');
  });

  it('the Tab key still completes through the same candidates', () => {
    const s = sessionWith(fakeSubShell(['SELECT']));
    s.setInputBuf('SEL');
    expect(s.handleKey({ key: 'Tab' })).toBe(true);
    expect(s.getInputBuf()).toBe('SELECT');
  });
});
