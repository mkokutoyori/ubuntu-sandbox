import type { TutorialStep } from '@/labs/tutorial/engine';
import { oracleStepBuilders } from '@/labs/tutorial/oracleSteps';
import { BACKUP_EXPORT, BACKUP_MOUNT, HOSTS } from '../plan';

const ORA = HOSTS.oracle.device;
const SAUV = HOSTS.backup.device;
const { root, oracle, rman } = oracleStepBuilders(ORA);

const NO_RMAN_ERROR = { forbids: [/RMAN-\d{5}/] };

export const PART_TWO_STEPS: readonly TutorialStep[] = [
  root('ch6-montage', ORA, `grep sauvegardes /etc/fstab\nmount -a\nmount | grep ${BACKUP_MOUNT}\ndf -h ${BACKUP_MOUNT}\nls -ld ${BACKUP_MOUNT}`, [/^srv-sauv:\/srv\/sauvegardes \/sauvegardes nfs defaults 0 0$/m, /^srv-sauv:\/srv\/sauvegardes on \/sauvegardes type nfs \(rw/m, /^srv-sauv:\/srv\/sauvegardes\s+48G\s+/m, /^drwxrwxr-x \d+ oracle oinstall .+\/sauvegardes\S*$/m]),
  oracle('ch6-ecriture', ORA, `touch ${BACKUP_MOUNT}/essai\nls -l ${BACKUP_MOUNT}\nrm ${BACKUP_MOUNT}/essai`, [/^-rw-r--r-- 1 oracle oinstall 0 .+ essai$/m], { forbids: [/denied/i] }),
  rman('ch6-format-u', `BACKUP DATABASE FORMAT '${BACKUP_MOUNT}/%U';`, [/piece handle=\/sauvegardes\/\w{8}_\d+_1_1 tag=TAG\d{8}T\d{6} /, /^Finished backup at /m, /piece handle=\S+\/fast_recovery_area\/\S+\/autobackup\//], NO_RMAN_ERROR),
  root('ch6-cote-serveur', SAUV, `ls -l ${BACKUP_EXPORT}`, [/^-rw-r----- 1 oracle oinstall \d{9,} .+ \w{8}_\d+_1_1$/m]),
  rman('ch6-format-fixe', `BACKUP DATAFILE 4 FORMAT '${BACKUP_MOUNT}/users.bkp';`, [/piece handle=\/sauvegardes\/users\.bkp tag=TAG/, /^Finished backup at /m], NO_RMAN_ERROR),
  rman('ch6-format-fixe-encore', `BACKUP DATAFILE 4 FORMAT '${BACKUP_MOUNT}/users.bkp';`, [/^RMAN-03009: failure of backup command on ORA_DISK_1 channel at /m, /^ORA-19504: failed to create file "\/sauvegardes\/users\.bkp"$/m, /^ORA-27038: created file already exists$/m], { forbids: [/Finished backup at/] }),
  rman('ch6-format-lisible', `BACKUP DATABASE FORMAT '${BACKUP_MOUNT}/%d_%T_%U.bkp' TAG 'refuge_complet';`, [/piece handle=\/sauvegardes\/ORCL_\d{8}_\w{8}_\d+_1_1\.bkp tag=REFUGE_COMPLET /], NO_RMAN_ERROR),
  rman('ch6-run-canal', `RUN {\n  ALLOCATE CHANNEL disque1 DEVICE TYPE DISK FORMAT '${BACKUP_MOUNT}/%d_%T_%U.bkp';\n  BACKUP DATABASE TAG 'canal_manuel';\n}`, [/^allocated channel: disque1$/m, /^channel disque1: starting full datafile backup set$/m, /piece handle=\/sauvegardes\/ORCL_\d{8}_\w{8}_\d+_1_1\.bkp tag=CANAL_MANUEL /, /^released channel: disque1$/m], { forbids: [/ORA_DISK_1/, /RMAN-\d{5}/] }),
  rman('ch6-list-summary', 'LIST BACKUP SUMMARY;', [/^\d+\s+B\s+F\s+A\s+DISK\s+\S+\s+1\s+1\s+NO\s+REFUGE_COMPLET$/m, /^\d+\s+B\s+F\s+A\s+DISK\s+\S+\s+1\s+1\s+NO\s+CANAL_MANUEL$/m]),
  rman('ch6-list-controlfile', 'LIST BACKUP OF CONTROLFILE;', [/Piece Name: \S+\/fast_recovery_area\/\S+\/autobackup\//, /Control File Included: Ckp SCN: \d+/], { forbids: [/Piece Name: \/sauvegardes/], head: 12, tail: 7 }),
  oracle('ch6-ls', ORA, `ls -l ${BACKUP_MOUNT}`, [/^-rw-r----- 1 oracle oinstall\s+\d+ .+ users\.bkp$/m, /^-rw-r----- 1 oracle oinstall\s+\d+ .+ ORCL_\d{8}_\w{8}_\d+_1_1\.bkp$/m]),
  rman('ch6-tp-sauvegarde', `BACKUP DATAFILE 5 FORMAT '${BACKUP_MOUNT}/refuge_%d_%s_%p.bkp' TAG 'refuge_donnees';`, [/piece handle=\/sauvegardes\/refuge_ORCL_\d+_1\.bkp tag=REFUGE_DONNEES /], NO_RMAN_ERROR),
  root('ch6-tp-verif', SAUV, `ls -l ${BACKUP_EXPORT}/refuge_*`, [/^-rw-r----- 1 oracle oinstall \d+ .+ \/srv\/sauvegardes\/refuge_ORCL_\d+_1\.bkp$/m]),
];
