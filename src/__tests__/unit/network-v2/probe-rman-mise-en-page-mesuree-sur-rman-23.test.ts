/**
 * Mise en page de RMAN relevee sur un vrai RMAN 23.26.4 (conteneur gvenzl/oracle-free:full, base FREE, sauvegardes T1 et CF1, commandes de LIST, REPORT et
 * LIST COPY lues dans le journal du conteneur). Le simulateur affiche 19c : ce qui suit est la forme mesuree, a verifier sur 19c quand une image 19c sera accessible.
 * Avant : les lignes Starting et Finished, les colonnes de duree et la banniere portaient une date longue (`30-NOV-2026 12:14:10`), LIST BACKUP groupait tous les jeux
 * sous un seul en-tete et ecrivait `Encrypted: NO` et un nom de piece indente de dix espaces, la liste des fichiers d'un jeu avait des colonnes sans `Abs Fuz SCN` ni
 * `Sparse`, REPORT OBSOLETE tenait sur une ligne par jeu, LIST COPY vide ne nommait qu'un type de copie et LIST BACKUP vide ecrivait `no backup found in the repository`.
 * Discrimine par `git stash` sur src/terminal : tous les cas tombent avant, sauf le TEMOIN (la sauvegarde reussit).
 
 * The lab turns CONTROLFILE AUTOBACKUP OFF: the measured outputs carry no autobackup, and 19c turns it ON by default (measured on RMAN 19.3.0.0.0).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  lab.rman(lab.prod, 'CONNECT TARGET /;\nCONFIGURE CONTROLFILE AUTOBACKUP OFF;');
});

const rman = (...lines: string[]): string => lab.rman(lab.prod, ['CONNECT TARGET /;', ...lines].join('\n'));

describe('mise en page de RMAN mesuree', () => {
  it('TEMOIN — une sauvegarde reussit', () => {
    expect(rman("BACKUP DATABASE TAG 'T1';")).toContain('tag=T1');
  });

  it('Starting et Finished ne portent que la date sur deux chiffres d annee', () => {
    const out = rman("BACKUP DATABASE TAG 'T1';");
    expect(out).toMatch(/\nStarting backup at \d\d-[A-Z]{3}-\d\d\n/);
    expect(out).toMatch(/\nFinished backup at \d\d-[A-Z]{3}-\d\d(\n|$)/);
  });

  it('la banniere porte l heure comme `Mon Nov 30 12:12:26 2026`', () => {
    expect(rman('LIST BACKUP;')).toMatch(/Production on [A-Z][a-z]{2} [A-Z][a-z]{2} \d\d \d\d:\d\d:\d\d \d{4}\n/);
  });

  it('LIST BACKUP donne un en-tete par jeu, le nom de piece a huit espaces et pas de colonne Encrypted', () => {
    const out = rman("BACKUP DATABASE TAG 'T1';", "BACKUP CURRENT CONTROLFILE TAG 'CF1';", 'LIST BACKUP;');
    expect(out.match(/BS Key {2}Type LV Size {7}Device Type Elapsed Time Completion Time\n/g)).toHaveLength(3);
    expect(out).toMatch(/\n {8}BP Key: \d+ {3}Status: AVAILABLE {2}Compressed: NO {2}Tag: T1\n {8}Piece Name: /);
    expect(out).not.toContain('Encrypted');
    expect(out).toMatch(/\n {2}Control File Included: Ckp SCN: \d+ {6}Ckp time: \d\d-[A-Z]{3}-\d\d(\n|$)/);
  });

  it('la liste des fichiers d un jeu a les colonnes Abs Fuz SCN et Sparse', () => {
    const out = rman("BACKUP DATABASE TAG 'T1';", 'LIST BACKUP;');
    expect(out).toContain('  File LV Type Ckp SCN    Ckp Time  Abs Fuz SCN Sparse Name\n  ---- -- ---- ---------- --------- ----------- ------ ----\n');
    expect(out).toMatch(/\n {2}1 {7}Full \d+ {4}\d\d-[A-Z]{3}-\d\d {14}NO {4}\//);
  });

  it('les listes vides disent `specification does not match any ... in the repository`', () => {
    const out = rman('LIST BACKUP;', 'LIST COPY;', 'LIST ARCHIVELOG ALL;', 'LIST EXPIRED BACKUP;');
    expect(out).toContain('\nspecification does not match any backup in the repository\n');
    expect(out).toContain('specification does not match any datafile copy in the repository\nspecification does not match any control file copy in the repository\nspecification does not match any archived log in the repository\n');
    expect(out).not.toContain('no backup found');
  });

  it('REPORT OBSOLETE ecrit une ligne Backup Set puis une ligne Backup Piece par piece', () => {
    const out = rman("BACKUP CURRENT CONTROLFILE TAG 'CF1';", "BACKUP CURRENT CONTROLFILE TAG 'CF2';", 'REPORT OBSOLETE;');
    expect(out).toMatch(/\nBackup Set {11}\d+ +\d\d-[A-Z]{3}-\d\d {9}\n {2}Backup Piece {7}\d+ +\d\d-[A-Z]{3}-\d\d {10}\//);
  });

  it('LIST INCARNATION n a pas de ligne de signes egal', () => {
    expect(rman('LIST INCARNATION;')).toMatch(/List of Database Incarnations\nDB Key/);
  });
});
