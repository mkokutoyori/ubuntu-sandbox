/**
 * Sonde : une base Oracle rouverte depuis un fichier de topologie est la
 * MEME base — meme DBID, meme historique d'incarnations (donc meme
 * identifiant de RESETLOGS, le `%r` des noms de journaux archives), et un
 * SCN qui ne recule pas.
 *
 * Mesure avant le correctif : deux rendus du livre RMAN, chacun sur le lab
 * refuge.json rouvert, imprimaient `connected to target database: ORCL
 * (DBID=2191922239)` puis `(DBID=3673845504)`, et
 * `1_2_1252074900.dbf` puis `1_2_1252281560.dbf`. Le DBID etait un hachage
 * de l'identifiant interne de l'equipement, qui change a chaque import ; la
 * date de l'incarnation etait celle de la creation de l'objet ; le SCN
 * repartait de 1 000 000. Une sauvegarde automatique du fichier de
 * controle (`c-<DBID>-…`) faite avant l'export ne designait donc plus la
 * base rouverte.
 *
 * L'horloge virtuelle avance de 36 heures entre l'export et la
 * reouverture, comme entre les deux rendus mesures : sans cela, la date de
 * l'incarnation et celle de la reouverture tombent dans la meme seconde.
 *
 * Discrimination (`git stash`) : 4 des 6 cas tombent avant le correctif.
 * Passent des deux cotes : le TEMOIN (deux serveurs rouverts ensemble
 * gardent deux DBID distincts) et le cas d'un serveur qui n'a jamais
 * demarre Oracle (aucune identite exportee, aucune base creee).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';
import { getOracleDatabase, getRegisteredOracleDatabase, resetAllOracleInstances } from '@/terminal/commands/database';
import type { Equipment } from '@/network';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

let clock: VirtualTimeScheduler;

beforeEach(() => {
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
  EquipmentRegistry.getInstance().clear();
  resetAllOracleInstances();
});

async function reopened(devices: Equipment[]): Promise<{ json: TopologyExport; byName: (name: string) => LinuxServer }> {
  const json = JSON.parse(JSON.stringify(exportTopology('lab', new Map(devices.map((device) => [device.getId(), device])), []))) as TopologyExport;
  resetAllOracleInstances();
  clock.advance(36 * 3_600_000);
  const result = await importTopology(json);
  return { json, byName: (name) => [...result.deviceInstances.values()].find((device) => device.getName() === name) as LinuxServer };
}

const sysdba = async (server: LinuxServer, sql: string): Promise<string> => {
  const session = server.openShellSession({ user: 'oracle' });
  return server.executeCommandInSession(`sqlplus -s / as sysdba <<'EOF'\nSET HEADING OFF\n${sql}\nEOF`, session);
};

describe('une base rouverte est la meme base', () => {
  it('V$DATABASE donne le meme DBID avant l\'export et apres la reouverture', async () => {
    const server = new LinuxServer('linux-server', 'SRV-ORA');
    const before = getOracleDatabase(server.getId()).instance.getDbId();
    const { byName } = await reopened([server]);
    const output = await sysdba(byName('SRV-ORA'), 'SELECT dbid FROM v$database;');
    expect(output).toContain(String(before));
  });

  it('l\'identifiant de RESETLOGS des journaux archives ne change pas', async () => {
    const server = new LinuxServer('linux-server', 'SRV-ORA');
    const before = getOracleDatabase(server.getId()).instance.getResetlogsId();
    const { byName } = await reopened([server]);
    const after = getRegisteredOracleDatabase(byName('SRV-ORA').getId())?.instance.getResetlogsId();
    expect(after).toBe(before);
  });

  it('le SCN de la base rouverte ne recule pas', async () => {
    const server = new LinuxServer('linux-server', 'SRV-ORA');
    const db = getOracleDatabase(server.getId());
    for (let i = 0; i < 3; i++) await sysdba(server, 'ALTER SYSTEM SWITCH LOGFILE;');
    await sysdba(server, 'CREATE TABLE t1 (n NUMBER);\nINSERT INTO t1 VALUES (1);\nCOMMIT;');
    const before = db.instance.getCurrentScn();
    const { byName } = await reopened([server]);
    const after = getRegisteredOracleDatabase(byName('SRV-ORA').getId())?.instance.getCurrentScn() ?? 0;
    expect(after).toBeGreaterThanOrEqual(before);
  });

  it('le fichier exporte porte l\'identite de la base', async () => {
    const server = new LinuxServer('linux-server', 'SRV-ORA');
    const dbid = getOracleDatabase(server.getId()).instance.getDbId();
    const { json } = await reopened([server]);
    expect(json.devices[0].oracleIdentity?.dbid).toBe(dbid);
  });

  it('TEMOIN : deux serveurs rouverts ensemble gardent deux DBID distincts', async () => {
    const first = new LinuxServer('linux-server', 'SRV-A');
    const second = new LinuxServer('linux-server', 'SRV-B');
    getOracleDatabase(first.getId());
    getOracleDatabase(second.getId());
    const { byName } = await reopened([first, second]);
    const dbidOf = (name: string) => getRegisteredOracleDatabase(byName(name).getId())?.instance.getDbId();
    expect(dbidOf('SRV-A')).not.toBe(dbidOf('SRV-B'));
  });

  it('un serveur qui n\'a jamais demarre Oracle n\'exporte aucune identite et n\'a aucune base', async () => {
    const plain = new LinuxServer('linux-server', 'PLAIN');
    const { json, byName } = await reopened([plain]);
    expect(json.devices[0].oracleIdentity).toBeUndefined();
    expect(getRegisteredOracleDatabase(byName('PLAIN').getId())).toBeUndefined();
  });
});
