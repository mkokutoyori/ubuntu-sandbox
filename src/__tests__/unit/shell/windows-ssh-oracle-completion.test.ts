/*
 * Sonde — la completion de SQL*Plus et de RMAN lancés sur un serveur Linux depuis la console WINDOWS (ssh). Releve dans le vrai navigateur
 * (e2e/oracle-completion-windows.spec.ts) : une fois dans le prompt `SQL>` distant, Tab ne faisait rien. Ce test refait l'exercice sans navigateur,
 * avec la session de terminal Windows, pour trouver ou la chaine casse (tampon de saisie, candidats du canal, politique de Tab).
 *
 * Le test n'appelle PAS reinstallDefaultShells : l'application ne l'appelle pas au demarrage non plus, et c'est ce qui masquait le defaut (0) : tant qu'aucune session locale n'avait
 * lance un sous-shell, ShellFactory etait vide cote serveur SSH, `sqlplus` tape sur un serveur Linux depuis la console Windows tombait dans l'execution unique du shell de connexion
 * (banniere, `SQL> Disconnected`, retour au bash) au lieu d'ouvrir le prompt. Autres defauts trouves ainsi : (1) la console Windows lisait la saisie dans le tampon du sous-shell alors que le champ visible lie `session.input`, donc Tab ne voyait
 * jamais ce que l'utilisateur tapait ; (2) le style de completion d'un sous-shell imbrique etait toujours cyclique : le serveur ne disait pas ce que le sous-shell de tete declare (il le dit maintenant dans le resultat de ligne,
 * `nestedCompletion`), sans changer un interprete empile comme python3, qui reste cyclique (probe-ssh-windows-parcourt-son-arborescence) ; (3) l'apercu grise n'existait pas pour un sous-shell distant,
 * dont les candidats ne sont obtenus que par le canal (asynchrones) : il est maintenant calcule en arriere-plan et affiche des que la reponse arrive.
 * Discrimine par `git stash push -- src/terminal src/shell src/network/protocols` : les 4 premiers cas tombent ; le TEMOIN (bash distant) et le cas « tampon du sous-shell » passent avant comme apres.
 */
import { describe, expect, beforeEach, test } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { WindowsTerminalSession } from '@/terminal/sessions/WindowsTerminalSession';
import type { KeyEvent } from '@/terminal/sessions/TerminalSession';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';

function key(k: string, opts: { ctrlKey?: boolean } = {}): KeyEvent {
  return { key: k, ctrlKey: opts.ctrlKey ?? false, altKey: false, metaKey: false, shiftKey: false };
}

async function flush(times = 12): Promise<void> {
  for (let i = 0; i < times; i++) await new Promise((resolve) => setTimeout(resolve, 5));
}

async function typeSub(t: WindowsTerminalSession, line: string): Promise<void> {
  t.setInputBuf(line);
  t.handleKey(key('Enter'));
  await flush();
}

async function tab(t: WindowsTerminalSession, line: string): Promise<string> {
  t.setInput(line);
  t.handleKey(key('Tab'));
  await flush();
  return t.input;
}

let term: WindowsTerminalSession;

beforeEach(async () => {
  __setSuperuserIsOsdba(true);
  resetAllOracleInstances();
  EquipmentRegistry.getInstance().clear();
  const win = new WindowsPC('windows-pc', 'winA', 0, 0);
  const server = new LinuxServer('linux-server', 'linuxSrv', 0, 0);
  const sw = new GenericSwitch('switch-generic', 'sw', 8, 0, 0);
  const mask = new SubnetMask('255.255.255.0');
  [win, server].forEach((d, i) => new Cable(`c${i}`).connect(d.getPorts()[0], sw.getPorts()[i]));
  win.getPorts()[0].configureIP(new IPAddress('10.0.0.3'), mask);
  server.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), mask);
  await server.executeCommand('useradd -m alice');
  await server.executeCommand('echo alice:alice | chpasswd');
  term = new WindowsTerminalSession('t', win);
  await term.init();
  term.setInput('ssh -o StrictHostKeyChecking=no alice@10.0.0.2');
  term.handleKey(key('Enter'));
  await flush();
  if (term.currentInputMode.type === 'password') {
    term.setPasswordBuf('alice');
    term.handleKey(key('Enter'));
    await flush();
  }
});

describe('Tab inside SQL*Plus and RMAN reached over SSH from a Windows console', () => {
  test('SQL*Plus: a unique candidate, a table, and the readline prefix for several', async () => {
    await typeSub(term, 'sqlplus / as sysdba');
    expect(term.getPrompt()).toMatch(/^SQL>/);
    expect(await tab(term, 'sel')).toBe('SELECT');
    expect(await tab(term, 'SET SERVEROUTPUT ')).toBe('SET SERVEROUTPUT O');
  });

  test('RMAN: a command and a tablespace', async () => {
    await typeSub(term, 'rman target /');
    expect(term.getPrompt()).toMatch(/^RMAN>/);
    expect(await tab(term, 'crossc')).toBe('CROSSCHECK');
    expect(await tab(term, 'BACKUP TABLESPACE us')).toBe('BACKUP TABLESPACE USERS');
  });

  test('the same completion works when the text sits in the sub-shell buffer instead of the command line', async () => {
    await typeSub(term, 'sqlplus / as sysdba');
    term.setInputBuf('SELECT * FROM v$versi');
    term.handleKey(key('Tab'));
    await flush();
    expect(term.getInputBuf()).toBe('SELECT * FROM V$VERSION');
  });

  test('the grey preview reads the command line too, and accepting it appends to that line', async () => {
    await typeSub(term, 'sqlplus / as sysdba');
    term.setGhostTextEnabled(true);
    term.setInput('SELECT * FROM v$versi');
    await flush();
    expect(term.getGhostSuggestion()).toBe('ON');
    expect(term.acceptGhost()).toBe(true);
    expect(term.input).toBe('SELECT * FROM v$versiON');
  });

  test('TEMOIN — the remote bash still completes its own commands before the sub-shell opens', async () => {
    expect(await tab(term, 'whoam')).toBe('whoami');
  });
});
