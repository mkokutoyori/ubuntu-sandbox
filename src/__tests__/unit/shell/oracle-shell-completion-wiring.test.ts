/*
 * Sonde — la completion de SQL*Plus et de RMAN traverse les adaptateurs IShell. Le terminal ne parle pas aux sous-shells directement : il les tient
 * derriere SqlPlusShell / RmanShell puis ShellSubShellAdapter. Releve dans le vrai navigateur (Playwright) : malgre `completionStyle()` sur les
 * sous-shells, Tab PARCOURAIT les candidats au lieu de completer le prefixe commun puis de lister, parce que ni IShell ni les adaptateurs ne
 * transportaient le style ; `completionStart` s'arretait de meme a SqlPlusShell et RmanShell. Les tests de sous-shell directs ne pouvaient pas le voir.
 *
 * Discrimine par `git stash push -- src/shell` : les 3 cas tombent (le TEMOIN aussi : `completionStyle` n'existait pas sur l'adaptateur) ; il fixe que ce qui ne declare aucun style garde le defaut cyclique.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';
import { ShellFactory } from '@/shell/ShellFactory';
import { reinstallDefaultShells } from '@/shell/registerDefaults';
import { ShellSubShellAdapter } from '@/shell/ShellSubShellAdapter';
import type { IShell } from '@/shell/IShell';

reinstallDefaultShells();

let server: LinuxServer;

beforeEach(() => {
  __setSuperuserIsOsdba(true);
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'ORA');
});

async function launch(line: string): Promise<IShell> {
  const bash = ShellFactory.create('bash', { device: server, user: 'root' });
  const launched = await bash.processLine(line);
  return launched.childShell as IShell;
}

describe('Oracle shells expose their completion contract through the adapters', () => {
  it('SQL*Plus completes in readline style and reports where the word starts', async () => {
    const shell = await launch('sqlplus / as sysdba');
    const adapter = new ShellSubShellAdapter(shell);
    expect(adapter.completionStyle()).toBe('readline');
    expect(adapter.completionStart('DESC SYS.V$VER')).toBe(5);
    expect(adapter.getCompletions('SET SERVEROUTPUT ')).toEqual(['ON', 'OFF']);
  });

  it('RMAN completes in readline style through the same adapter', async () => {
    const shell = await launch('rman target /');
    const adapter = new ShellSubShellAdapter(shell);
    expect(adapter.completionStyle()).toBe('readline');
    expect(adapter.completionStart('BACKUP DATA')).toBe(7);
    expect(adapter.getCompletions('crossc')).toEqual(['CROSSCHECK']);
  });

  it('TEMOIN — a shell that declares no style keeps the cycling default', () => {
    const bash = ShellFactory.create('bash', { device: server, user: 'root' });
    expect(new ShellSubShellAdapter(bash).completionStyle()).toBe('cycling');
  });
});
