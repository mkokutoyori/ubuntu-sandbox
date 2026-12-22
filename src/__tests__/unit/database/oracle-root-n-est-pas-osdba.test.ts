/*
 * Sonde — root n'est pas OSDBA : `sqlplus / as sysdba` et `rman target /` lances par root sont refuses (ORA-01017).
 *
 * Mesure sur 19.9.1 (uid 0, groupes root seulement) : `sqlplus / as sysdba` repond `ORA-01017: invalid username/password; logon denied`,
 * `rman target /` repond RMAN-00554 puis RMAN-04005 et la meme ORA-01017 ; ORA-01031 etait une premisse fausse de ce fichier.
 *
 * Releve AVANT : la machine Oracle etait provisionnee « comme si ses administrateurs etaient DBA » : root, alice, bob, carl et dave etaient ajoutes au groupe `dba`.
 * Un `sqlplus / as sysdba` tape en root passait, alors qu'Oracle (Database Installation Guide for Linux, OSDBA group) n'admet par authentification systeme que les
 * membres du groupe OSDBA, et que le paquet de preinstallation n'y met que `oracle`. Un tutoriel qui enseigne « on sauvegarde en oracle, jamais en root » ne peut
 * pas reposer sur un simulateur qui laisse root tout faire.
 *
 * Le comportement fidele est celui de la production ; les suites ecrites avant lui le retrouvent par `__setSuperuserIsOsdba(true)` (setupGlobalState).
 *
 * Mesure sur 19.9.1 en root : `rman` sans cible demarre et rend 0 ; `CONNECT TARGET /` tape dans la session repond la pile puis la seule ORA-01017
 * (rien n'etait refuse dans la session, et un `rman` sans cible lance par un non-OSDBA etait refuse comme s'il avait vise la cible).
 *
 * Discrimine par `git stash push -- src/network src/terminal` : 3 des 4 premiers cas tombaient avant que root soit refuse ; le cinquieme (rman sans cible,
 * CONNECT TARGET / dans la session) tombe seul contre le commit qui a pose ORA-01017. Le TEMOIN (oracle est admis) passe des deux cotes ; il garde le laboratoire.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';

let server: LinuxServer;

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  resetAllOracleInstances();
  Logger.reset();
  __setSuperuserIsOsdba(false);
  server = new LinuxServer('linux-server', 'ORA-1', 0, 0);
});

const asSysdba = (shell: string) => server.executeCommand(`${shell}sqlplus -s / as sysdba <<'E'\nSELECT 7 AS n FROM dual;\nE${shell === '' ? '' : '"'}`);

describe('qui est OSDBA', () => {
  it('TEMOIN — oracle, du groupe dba, se connecte', async () => {
    await asSysdba('');
    expect(await server.executeCommand("su - oracle -c \"sqlplus -s / as sysdba <<'E'\nSELECT 7 AS n FROM dual;\nE\"")).toMatch(/-{10}\s+7\b/);
  });

  it('root est refuse : ORA-01017', async () => {
    expect(await asSysdba('')).toContain('ORA-01017: invalid username/password; logon denied');
  });

  it('rman target / lance par root est refuse', async () => {
    expect(await server.executeCommand("printf 'SHOW ALL;\\n' | rman target /")).toMatch(/RMAN-04005: error from target database: \nORA-01017: invalid username\/password; logon denied/);
  });

  it('root starts rman without a target, and CONNECT TARGET / typed in the session gets ORA-01017 under the error stack', async () => {
    expect(await server.executeCommand("printf 'exit\\n' | rman; echo exit=$?")).toMatch(/RMAN> exit\n\nRecovery Manager complete\.\nexit=0$/);
    const connect = await server.executeCommand("printf 'connect target /\\nexit\\n' | rman; echo exit=$?");
    expect(connect).toContain('RMAN-00571: ===========================================================\nRMAN-00569: =============== ERROR MESSAGE STACK FOLLOWS ===============\nRMAN-00571: ===========================================================\nORA-01017: invalid username/password; logon denied\n');
    expect(connect).not.toContain('connected to target database');
    expect(connect).toMatch(/Recovery Manager complete\.\nexit=1$/);
  });

  it('root n est pas membre du groupe dba', async () => {
    await server.executeCommand("sqlplus -s / as sysdba <<'E'\nSELECT 1 FROM dual;\nE");
    expect(await server.executeCommand('id -Gn root')).not.toContain('dba');
  });
});
