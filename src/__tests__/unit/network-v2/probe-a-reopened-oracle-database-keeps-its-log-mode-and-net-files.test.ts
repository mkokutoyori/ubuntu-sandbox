/**
 * Sonde : une base Oracle rouverte depuis un fichier de topologie garde ce que son fichier de controle et son disque portaient :
 * le mode ARCHIVELOG et FORCE LOGGING (deux faits du fichier de controle, lus par V$DATABASE), et les fichiers Oracle Net que
 * l'operateur a modifies (tnsnames.ora, listener.ora), que le resolveur et le listener lisent sur le disque.
 *
 * Mesure avant le correctif, sur le lab refuge.json du livre RMAN : apres `ALTER DATABASE ARCHIVELOG` et
 * `ALTER DATABASE FORCE LOGGING`, export puis import, `SELECT log_mode, force_logging FROM v$database` repondait
 * `NOARCHIVELOG NO`, et le premier `BACKUP DATAFILE 4` base ouverte echouait (RMAN-06149). Un alias ajoute a tnsnames.ora
 * avait disparu : l'installation d'Oracle, rejouee a la reouverture, reecrivait les fichiers de $ORACLE_HOME/network/admin
 * apres que l'import les avait restaures.
 *
 * Discrimination (`git stash`) : 4 des 6 cas tombent avant le correctif. Passent des deux cotes : le TEMOIN (une base jamais
 * passee en ARCHIVELOG se rouvre en NOARCHIVELOG) et l'installation d'une machine neuve, qui ecrit toujours le tnsnames.ora
 * d'usine (non-regression : garder le fichier de l'operateur ne doit pas empecher de creer celui qui manque).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';
import { getOracleDatabase, resetAllOracleInstances } from '@/terminal/commands/database';
import { ORACLE_CONFIG } from '@/database/oracle/OracleConfig';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

const TNSNAMES = `${ORACLE_CONFIG.NETWORK_ADMIN}/tnsnames.ora`;
const LISTENER = `${ORACLE_CONFIG.NETWORK_ADMIN}/listener.ora`;

beforeEach(() => {
  __setDefaultScheduler(new VirtualTimeScheduler());
  EquipmentRegistry.getInstance().clear();
  resetAllOracleInstances();
});

async function reopened(server: LinuxServer): Promise<LinuxServer> {
  const json = JSON.parse(JSON.stringify(exportTopology('lab', new Map([[server.getId(), server]]), []))) as TopologyExport;
  resetAllOracleInstances();
  const result = await importTopology(json);
  return [...result.deviceInstances.values()].find((device) => device.getName() === server.getName()) as LinuxServer;
}

const asOracle = (server: LinuxServer, command: string): Promise<string> =>
  server.executeCommandInSession(command, server.openShellSession({ user: 'oracle' }));

const sysdba = (server: LinuxServer, sql: string): Promise<string> =>
  asOracle(server, `sqlplus -s / as sysdba <<'EOF'\nSET HEADING OFF\n${sql}\nEOF`);

const LOG_MODE = 'SELECT log_mode || \' \' || force_logging FROM v$database;';

describe('une base rouverte garde son mode de journalisation et ses fichiers Oracle Net', () => {
  it('temoin : une base jamais passee en ARCHIVELOG se rouvre en NOARCHIVELOG', async () => {
    const server = new LinuxServer('linux-server', 'SRV-ORA');
    getOracleDatabase(server.getId());
    expect(await sysdba(await reopened(server), LOG_MODE)).toMatch(/NOARCHIVELOG NO/);
  });

  it('le mode ARCHIVELOG survit a l\'export et a l\'import', async () => {
    const server = new LinuxServer('linux-server', 'SRV-ORA');
    getOracleDatabase(server.getId());
    await sysdba(server, 'SHUTDOWN IMMEDIATE\nSTARTUP MOUNT\nALTER DATABASE ARCHIVELOG;\nALTER DATABASE OPEN;');
    expect(await sysdba(server, LOG_MODE)).toMatch(/\bARCHIVELOG NO/);
    expect(await sysdba(await reopened(server), LOG_MODE)).toMatch(/(?<!NO)ARCHIVELOG NO/);
  });

  it('FORCE LOGGING survit a l\'export et a l\'import', async () => {
    const server = new LinuxServer('linux-server', 'SRV-ORA');
    getOracleDatabase(server.getId());
    await sysdba(server, 'ALTER DATABASE FORCE LOGGING;');
    expect(await sysdba(await reopened(server), LOG_MODE)).toMatch(/NOARCHIVELOG YES/);
  });

  it('l\'alias que l\'operateur a ajoute a tnsnames.ora est toujours la', async () => {
    const server = new LinuxServer('linux-server', 'SRV-ORA');
    getOracleDatabase(server.getId());
    await asOracle(server, `printf 'SECOURS =\\n  (DESCRIPTION = (ADDRESS = (PROTOCOL = TCP)(HOST = srv-secours)(PORT = 1521)) (CONNECT_DATA = (SERVICE_NAME = ORCL)))\\n' >> ${TNSNAMES}`);
    const after = await reopened(server);
    expect(await asOracle(after, `grep -c '^SECOURS =' ${TNSNAMES}`)).toMatch(/^1$/m);
    expect(await asOracle(after, `grep -c '^ORCL =' ${TNSNAMES}`)).toMatch(/^1$/m);
  });

  it('le listener.ora modifie par l\'operateur n\'est pas reecrit', async () => {
    const server = new LinuxServer('linux-server', 'SRV-ORA');
    getOracleDatabase(server.getId());
    await asOracle(server, `sed -i 's/(PORT = 1521)/(PORT = 1531)/' ${LISTENER}`);
    expect(await asOracle(await reopened(server), `grep -c 'PORT = 1531' ${LISTENER}`)).toMatch(/^1$/m);
  });

  it('une machine neuve recoit le tnsnames.ora d\'usine', async () => {
    const server = new LinuxServer('linux-server', 'SRV-ORA');
    getOracleDatabase(server.getId());
    expect(await asOracle(server, `grep -c '^ORCLPDB =' ${TNSNAMES}`)).toMatch(/^1$/m);
  });
});
