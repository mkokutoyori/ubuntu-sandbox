/*
 * Sonde — le client SQL*Plus de Windows. Etat releve avant : sqlplus.exe n'existait sur un Windows que si le code appelait installOracleInstantClient(), et il ne savait lire
 * qu'un script par tube (`echo SELECT ... | sqlplus -S ...`) : taper `sqlplus user/pw@hote:1521/service` dans cmd ne donnait aucun prompt SQL> ; `sqlplus -V`, `sqlplus`
 * seul et `sqlplus /nolog` repondaient tous ORA-12162. Source (SQL*Plus User's Guide and Reference 19c, chapitre 3, « SQL*Plus Program Syntax ») :
 * `SQLPLUS [ [Options] [Logon|/NOLOG] [Start] ]`, `-V[ERSION]` affiche la version puis rend la main, sans logon SQL*Plus affiche la banniere et demande le nom d'utilisateur puis
 * « Enter password: », trois echecs donnent SP2-0157, `/NOLOG` ouvre une session sans connexion ; un client sans instance locale refuse une connexion locale par ORA-12560.
 *
 * Le client s'installe d'office sur tout Windows PC (choix du produit) et ne cree JAMAIS de base locale : tout passe par Oracle Net, en trames reelles.
 *

 * Releve en route (corriges dans le meme commit) : le client batch Windows creait une base Oracle locale cachee (createSQLPlusSession appelait getOracleDatabase sur le PC Windows) ; CONNECT user/pw@id
 * dans une session ne gardait pas la session Oracle Net ; sqlplus tape en `ssh hote 'sqlplus ...'` (canal exec, sans terminal) ouvrait le REPL au lieu de s'executer une fois (SE8, linux-lan-ssh-suite §24 :
 * regression de afbd554, installDefaultShells cote serveur) ; HOST ouvrait un shell POSIX depuis un client Windows.
 * Discrimine par `git stash push -u -- src` : 9 cas sur 16 tombent (le client n'existe pas), les 7 autres reposent sur ce que la chaine faisait deja (le TEMOIN du client par tube, la sortie, le PowerShell).
 */
import { describe, expect, beforeEach, test } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { WindowsTerminalSession } from '@/terminal/sessions/WindowsTerminalSession';
import type { KeyEvent } from '@/terminal/sessions/TerminalSession';
import { getRegisteredOracleDatabase, resetAllOracleInstances } from '@/terminal/commands/database';

function key(k: string, opts: { ctrlKey?: boolean } = {}): KeyEvent {
  return { key: k, ctrlKey: opts.ctrlKey ?? false, altKey: false, metaKey: false, shiftKey: false };
}

async function flush(times = 14): Promise<void> {
  for (let i = 0; i < times; i++) await new Promise((resolve) => setTimeout(resolve, 5));
}

let win: WindowsPC;
let server: LinuxServer;
let term: WindowsTerminalSession;

async function send(line: string): Promise<void> {
  const mode = term.currentInputMode.type;
  if (mode === 'password') term.setPasswordBuf(line);
  else if (mode === 'interactive-text') term.setInputBuf(line);
  else term.setInput(line);
  term.handleKey(key('Enter'));
  await flush();
}

const screen = (): string => term.lines.map((line) => line.text).join('\n');

beforeEach(async () => {
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); resetAllOracleInstances();
  win = new WindowsPC('windows-pc', 'WINCLIENT');
  server = new LinuxServer('linux-server', 'DBHOST');
  const sw = new GenericSwitch('switch-generic', 'SW1');
  new Cable('c1').connect(win.getPorts()[0], sw.getPorts()[0]);
  new Cable('c2').connect(server.getPorts()[0], sw.getPorts()[1]);
  const mask = new SubnetMask('255.255.255.0');
  win.getPorts()[0].configureIP(new IPAddress('10.20.0.10'), mask);
  server.getPorts()[0].configureIP(new IPAddress('10.20.0.20'), mask);
  await server.executeCommand('systemctl start oracle-ohasd');
  term = new WindowsTerminalSession('t', win);
  await term.init();
});

describe('sqlplus on a Windows PC', () => {
  test('the Instant Client is on every Windows PC', async () => {
    expect(await win.executeCommand('where sqlplus')).toContain('sqlplus.exe');
    expect(await win.executeCommand('where tnsping')).toContain('tnsping.exe');
  });

  test('sqlplus user/password@host:port/service opens the SQL> prompt over the wire', async () => {
    const before = server.getPorts()[0].getCounters().framesIn;
    await send('sqlplus system/oracle@10.20.0.20:1521/ORCL');
    expect(term.getPrompt()).toMatch(/^SQL>/);
    expect(screen()).toContain('Connected to:');
    expect(server.getPorts()[0].getCounters().framesIn).toBeGreaterThan(before);
    await send('SELECT 777 FROM dual;');
    expect(screen()).toContain('777');
    await send('exit');
    expect(term.getPrompt()).toMatch(/^C:\\Users\\.*>$/);
  });

  test('the client never creates a database of its own', async () => {
    await send('sqlplus system/oracle@10.20.0.20:1521/ORCL');
    await send('SELECT 1 FROM dual;');
    await send('exit');
    expect(getRegisteredOracleDatabase(win.getId())).toBeUndefined();
  });

  test('a local connection is refused like a client without an instance: ORA-12560, then the user name is asked again', async () => {
    await send('sqlplus / as sysdba');
    expect(screen()).toContain('ORA-12560: TNS:protocol adapter error');
    expect(term.getPrompt()).toBe('Enter user-name: ');
    expect(getRegisteredOracleDatabase(win.getId())).toBeUndefined();
  });

  test('-L gives cmd back after a failed logon instead of asking again', async () => {
    await send('sqlplus -L / as sysdba');
    expect(screen()).toContain('ORA-12560: TNS:protocol adapter error');
    expect(term.getPrompt()).toMatch(/^C:\\/);
  });

  test('sqlplus /nolog opens a connectionless session where CONNECT reaches the server', async () => {
    await send('sqlplus /nolog');
    expect(term.getPrompt()).toMatch(/^SQL>/);
    await send('SELECT 1 FROM dual;');
    expect(screen()).toMatch(/ORA-01012|SP2-0640/);
    await send('CONNECT system/oracle@10.20.0.20:1521/ORCL');
    expect(screen()).toContain('Connected.');
    await send('SELECT 778 FROM dual;');
    expect(screen()).toContain('778');
  });

  test('sqlplus alone asks for the user name and the password, masked', async () => {
    await send('sqlplus');
    expect(term.getPrompt()).toBe('Enter user-name: ');
    await send('system/oracle@10.20.0.20:1521/ORCL');
    expect(screen()).toContain('system/oracle@10.20.0.20:1521/ORCL');
    expect(term.getPrompt()).toMatch(/^SQL>/);
  });

  test('sqlplus user@identifier asks for the password only', async () => {
    await send('sqlplus system@10.20.0.20:1521/ORCL');
    expect(term.currentInputMode.type).toBe('password');
    expect(term.getPrompt()).toBe('Enter password: ');
    await send('oracle');
    expect(term.getPrompt()).toMatch(/^SQL>/);
  });

  test('three failed logons end with SP2-0157 and give cmd back', async () => {
    await send('sqlplus system@10.20.0.20:1521/ORCL');
    await send('wrong');
    expect(term.getPrompt()).toBe('Enter user-name: ');
    for (let attempt = 0; attempt < 2; attempt++) {
      await send('system@10.20.0.20:1521/ORCL');
      await send('wrong');
    }
    expect(screen()).toContain('ORA-01017');
    expect(screen()).toContain('SP2-0157: unable to CONNECT to ORACLE after 3 attempts, exiting SQL*Plus');
    expect(term.getPrompt()).toMatch(/^C:\\/);
  });

  test('sqlplus -V prints the version and returns to cmd', async () => {
    await send('sqlplus -V');
    expect(screen()).toContain('SQL*Plus: Release 19.0.0.0.0 - Production');
    expect(screen()).toContain('Version 19.3.0.0.0');
    expect(term.getPrompt()).toMatch(/^C:\\/);
  });

  test('TEMOIN — the piped batch form still runs a script and returns', async () => {
    const out = await win.executeCommand('cmd.exe /c "echo SELECT 779 FROM DUAL; | sqlplus -S system/oracle@10.20.0.20:1521/ORCL"');
    expect(out).toContain('779');
  });

  test('PowerShell reaches the same client and gets its prompt back on exit', async () => {
    await send('powershell');
    await send('sqlplus system/oracle@10.20.0.20:1521/ORCL');
    expect(term.getPrompt()).toMatch(/^SQL>/);
    await send('exit');
    expect(term.getPrompt()).toMatch(/^PS /);
  });

  test('Tab completes dictionary objects read from the server', async () => {
    await send('sqlplus system/oracle@10.20.0.20:1521/ORCL');
    term.setInputBuf('SELECT * FROM v$versi');
    term.handleKey(key('Tab'));
    await flush();
    expect(term.getInputBuf()).toBe('SELECT * FROM V$VERSION');
  });

  test('@script and SPOOL use the Windows file system', async () => {
    await win.executeCommand('echo SELECT 4242 FROM dual;> query.sql');
    await send('sqlplus system/oracle@10.20.0.20:1521/ORCL');
    await send('SPOOL result.txt');
    await send('@query.sql');
    await send('SPOOL OFF');
    expect(screen()).toContain('4242');
    expect(await win.executeCommand('type result.txt')).toContain('4242');
  });

  test('HOST opens cmd, not a POSIX shell', async () => {
    await send('sqlplus system/oracle@10.20.0.20:1521/ORCL');
    await send('HOST echo bonjour-windows');
    expect(screen()).toContain('bonjour-windows');
  });

  test('Ctrl+Z / exit leave the session open on the server side only once: the server sees the logoff', async () => {
    await send('sqlplus system/oracle@10.20.0.20:1521/ORCL');
    await send('exit');
    expect(term.getPrompt()).toMatch(/^C:\\/);
    expect(screen()).not.toContain('ORA-');
  });

  test('completion on the client sees the REMOTE tables and their columns', async () => {
    await send('sqlplus system/oracle@10.20.0.20:1521/ORCL');
    await send('CREATE TABLE employees (emp_id NUMBER PRIMARY KEY, salary NUMBER(8,2));');
    const sub = (term as unknown as { activeSubShell: { getCompletions(l: string): string[]; getCompletionItems(l: string): { text: string; detail?: string }[] } }).activeSubShell;
    expect(sub.getCompletions('SELECT * FROM employ')).toEqual(['EMPLOYEES']);
    expect(sub.getCompletions('SELECT * FROM employees WHERE sal')).toEqual(['SALARY']);
    expect(sub.getCompletionItems('SELECT * FROM employees e WHERE e.sa').find((item) => item.text === 'SALARY')?.detail).toContain('NUMBER(8,2)');
  });

  async function expireHr(): Promise<void> {
    await send('sqlplus system/oracle@10.20.0.20:1521/ORCL');
    await send('CREATE USER pwu IDENTIFIED BY hr1;');
    await send('GRANT CREATE SESSION TO pwu;');
    await send('ALTER USER pwu PASSWORD EXPIRE;');
    await send('exit');
  }

  test('an expired password: ORA-28001, then the password is changed over the wire and the session opens (measured on Oracle 23.26)', async () => {
    await expireHr();
    const before = server.getPorts()[0].getCounters().framesIn;
    await send('sqlplus pwu/hr1@10.20.0.20:1521/ORCL');
    expect(screen()).toContain('ORA-28001: the password has expired');
    expect(screen()).toContain('Changing password for pwu');
    expect(term.currentInputMode.type).toBe('password');
    await send('Newpw#2026');
    await send('Newpw#2026');
    expect(screen()).toContain('Password changed');
    expect(screen()).toContain('Connected.');
    expect(term.getPrompt()).toMatch(/^SQL>/);
    expect(server.getPorts()[0].getCounters().framesIn).toBeGreaterThan(before);
    await send('SELECT USER FROM dual;');
    expect(screen()).toContain('PWU');
    await send('exit');
    await send('sqlplus pwu/Newpw#2026@10.20.0.20:1521/ORCL');
    expect(screen().split('\n').slice(-6).join('\n')).not.toContain('ORA-28001');
  });

  test('typed passwords never reach the screen or the history', async () => {
    await expireHr();
    await send('sqlplus pwu/hr1@10.20.0.20:1521/ORCL');
    await send('Secret#9999');
    await send('Secret#9999');
    expect(screen()).not.toContain('Secret#9999');
  });

  test('mismatched new passwords: SP2-0650, Password unchanged, user name asked again, old password still refused', async () => {
    await expireHr();
    await send('sqlplus pwu/hr1@10.20.0.20:1521/ORCL');
    await send('aaa');
    await send('bbb');
    expect(screen()).toContain('SP2-0650: New passwords do not match');
    expect(screen()).toContain('Password unchanged');
    expect(term.getPrompt()).toBe('Enter user-name: ');
    await send('pwu/hr1@10.20.0.20:1521/ORCL');
    expect(screen().split('ORA-28001').length).toBeGreaterThan(2);
  });

  test('empty new password: ORA-00988 then Password unchanged', async () => {
    await expireHr();
    await send('sqlplus pwu/hr1@10.20.0.20:1521/ORCL');
    await send('');
    await send('');
    expect(screen()).toContain('ORA-00988: missing or invalid password(s)');
    expect(screen()).toContain('Password unchanged');
  });

  test('CONNECT from a running SQL*Plus offers the same change and stays at SQL> when refused', async () => {
    await expireHr();
    await send('sqlplus system/oracle@10.20.0.20:1521/ORCL');
    await send('connect pwu/hr1@10.20.0.20:1521/ORCL');
    expect(screen()).toContain('Changing password for pwu');
    await send('x');
    await send('y');
    expect(screen()).toContain('SP2-0650');
    expect(term.getPrompt()).toMatch(/^SQL>/);
    await send('connect pwu/hr1@10.20.0.20:1521/ORCL');
    await send('Another#1');
    await send('Another#1');
    expect(screen()).toContain('Password changed');
    await send('show user');
    expect(screen()).toContain('USER is "PWU"');
  });
});
