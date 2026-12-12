/*
 * Sonde — `sqlplus hr@//127.0.0.1:1521/ORCL` et `sqlplus hr` tapes sur un serveur Linux ouvraient directement « SQL> » apres
 * « ORA-01017: invalid username/password; logon denied » : le mot de passe n'etait jamais demande, la connexion partait avec un mot
 * de passe vide. SQL*Plus invite « Enter password: » (saisie masquee) quand l'identifiant est donne sans mot de passe, puis, si la
 * connexion echoue, « Enter user-name: » (3 essais, SP2-0157). Le client Windows le faisait deja (SqlPlusLoginDialog) ; le chemin
 * serveur en etait la copie sans dialogue. Il reutilise maintenant le meme dialogue, et `sqlplus hr` (identifiant nu) est reconnu.
 *
 * Discrimination git stash sur src : 5 cas sur 6 tombent avant le correctif. TEMOIN : « hr/hr@… » (mot de passe donne) se connecte
 * directement, avant comme apres.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';
import { reinstallDefaultShells } from '@/shell';

beforeEach(() => {
  reinstallDefaultShells();
  EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
});

const key = (k: string) => ({ key: k, ctrlKey: false, altKey: false, metaKey: false, shiftKey: false });
const settle = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function terminal() {
  const server = new LinuxServer('linux-server', 'Server1');
  server.powerOn();
  const session = new LinuxTerminalSession('t', server);
  const type = async (command: string) => {
    const before = session.lines.length;
    session.setInput(command);
    session.handleKey(key('Enter'));
    await settle(400);
    return session.lines.slice(before + 1).map((l) => l.text);
  };
  const answer = async (value: string) => {
    const before = session.lines.length;
    session.setPasswordBuf(value);
    session.handleKey(key('Enter'));
    await settle(400);
    return session.lines.slice(before).map((l) => l.text);
  };
  const typeInSql = async (command: string) => {
    session.setInputBuf(command);
    session.handleKey(key('Enter'));
    await settle(400);
  };
  return { session, type, answer, typeInSql };
}

describe('sqlplus asks for the password on a Linux server', () => {
  it('an identifier with a connect string waits for the password instead of failing', async () => {
    const { session, type } = await terminal();
    const output = (await type('sqlplus hr@//127.0.0.1:1521/ORCL')).join('\n');
    expect(output).not.toContain('ORA-01017');
    expect(session.currentInputMode.type).toBe('password');
  });
  it('the right password connects', async () => {
    const { session, type, answer } = await terminal();
    await type('sqlplus hr@//127.0.0.1:1521/ORCL');
    const output = (await answer('hr')).join('\n');
    expect(output).toContain('Connected to:');
    expect(session.getPrompt()).toContain('SQL>');
  });
  it('a wrong password is refused and the user name is asked again', async () => {
    const { session, type, answer } = await terminal();
    await type('sqlplus hr@//localhost:1521/ORCL');
    const output = (await answer('nope')).join('\n');
    expect(output).toContain('ORA-01017');
    expect(session.getPrompt()).toContain('Enter user-name');
  });
  it('a bare user name is asked for its password too', async () => {
    const { session, type, answer } = await terminal();
    await type('sqlplus hr');
    expect(session.currentInputMode.type).toBe('password');
    expect((await answer('hr')).join('\n')).toContain('Connected to:');
  });
  it('three refusals end SQL*Plus with SP2-0157 and give the shell back', async () => {
    const { session, type, answer, typeInSql } = await terminal();
    await type('sqlplus hr');
    await answer('x');
    await typeInSql('hr');
    await answer('x');
    await typeInSql('hr');
    const output = (await answer('x')).join('\n');
    expect(output).toContain('SP2-0157');
    expect(session.getPrompt()).toContain('root@Server1');
  });
  it('WITNESS: a password given on the command line connects directly', async () => {
    const { session, type } = await terminal();
    const output = (await type('sqlplus hr/hr@//127.0.0.1:1521/ORCL')).join('\n');
    expect(output).toContain('Connected to:');
    expect(session.getPrompt()).toContain('SQL>');
  });
});
