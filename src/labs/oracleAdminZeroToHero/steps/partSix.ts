import type { StepExtra } from '@/labs/tutorial/oracleSteps';
import type { TutorialStep } from '@/labs/tutorial/engine';
import { oracleStepBuilders } from '@/labs/tutorial/oracleSteps';
import { APPLICATION_SCRIPT, HOSTS } from '../plan';

const ORA = HOSTS.oracle.device;
const APPLI = HOSTS.application.device;
const PC_USER = 'user';
const LISTENER_LOG = '/u01/app/oracle/diag/tnslsnr/srv-ora/listener/trace/listener.log';
const { root, oracle, sql } = oracleStepBuilders(ORA);

const personalShell = (device: string) => (id: string, input: string, expects: readonly RegExp[], extra: StepExtra = {}): TutorialStep => ({ id, device, user: PC_USER, kind: 'shell', input, expects, ...extra });
const visitor = personalShell(HOSTS.visitor.device);
const admin = personalShell(HOSTS.admin.device);

export const PART_SIX_STEPS: readonly TutorialStep[] = [

  visitor('ch37-visiteur', `tnsping ${HOSTS.oracle.address}/ORCL`, [/^OK \(\d+ msec\)$/m]),
  oracle('ch37-sqlnet', ORA, 'cat $ORACLE_HOME/network/admin/sqlnet.ora', [/NAMES\.DIRECTORY_PATH/], { forbids: [/VALIDNODE/] }),
  oracle('ch37-on', ORA, "cat >> $ORACLE_HOME/network/admin/sqlnet.ora <<'EOF'\nTCP.VALIDNODE_CHECKING = ON\nTCP.INVITED_NODES = (srv-appli, pc-admin)\nEOF\nlsnrctl reload", [/^The command completed successfully$/m]),
  visitor('ch37-on-visiteur', `tnsping ${HOSTS.oracle.address}/ORCL`, [/^OK \(\d+ msec\)$/m], { tail: 1 }),
  oracle('ch37-yes', ORA, "cd $ORACLE_HOME/network/admin\nsed -i 's/CHECKING = ON/CHECKING = yes/' sqlnet.ora\ngrep TCP sqlnet.ora\nlsnrctl reload | tail -n 1", [/^TCP\.VALIDNODE_CHECKING = yes$/m, /^The command completed successfully$/m]),
  visitor('ch37-yes-visiteur', `tnsping ${HOSTS.oracle.address}/ORCL`, [/^TNS-12547: TNS:lost contact$/m], { tail: 2 }),
  visitor('ch37-visiteur-sqlplus', `sqlplus -L -s karim/devine@${HOSTS.oracle.address}/ORCL`, [/^ORA-12547: TNS:lost contact$/m]),
  root('ch37-appli', APPLI, APPLICATION_SCRIPT, [/Dupin|ARRIVEE|arriv/i], { forbids: [/ORA-/] }),
  admin('ch37-admin', 'tnsping srv-ora/ORCL', [/^OK \(\d+ msec\)$/m], { tail: 1 }),
  oracle('ch37-soi-meme', ORA, `sqlplus -L -s karim/'\"Neige-Bleue-26\"'@${HOSTS.oracle.address}/ORCL`, [/^ORA-12547: TNS:lost contact$/m]),
  oracle('ch37-plus-inscrite', ORA, 'grep -i srv-ora /etc/hosts\nlsnrctl status | grep READY', [/^127\.0\.1\.1\s+/m, /status READY/]),
  oracle('ch37-liste', ORA, "cd $ORACLE_HOME/network/admin\nsed -i 's/(srv-appli, pc-admin)/(192.168.60.10, srv-appli, pc-admin)/' sqlnet.ora\ngrep INVITED sqlnet.ora\nlsnrctl reload | tail -n 1\nsqlplus -L -s karim/'\"Neige-Bleue-26\"'@192.168.60.10/ORCL <<< 'SHOW USER'", [/\(192\.168\.60\.10, srv-appli, pc-admin\)/, /^USER is "KARIM"$/m]),
  oracle('ch37-faute', ORA, "cd $ORACLE_HOME/network/admin\nsed -i 's/pc-admin)/pc-admin, srv-paye)/' sqlnet.ora\nlsnrctl reload", [/^TNS-00584: Valid node checking configuration error$/m]),
  root('ch37-faute-appli', APPLI, APPLICATION_SCRIPT, [/Dupin|ARRIVEE|arriv/i], { forbids: [/ORA-/] }),
  oracle('ch37-panne', ORA, 'lsnrctl stop | tail -n 1\nlsnrctl start | tail -n 8', [/^TNS-00584|^ TNS-00584/m, /^Listener failed to start\. See the error message\(s\) above\.\.\.$/m]),
  root('ch37-panne-appli', APPLI, APPLICATION_SCRIPT, [/ORA-12541/]),
  oracle('ch37-faute-journal', ORA, `grep resolving ${LISTENER_LOG}`, [/^Error while resolving host srv-paye$/m]),
  oracle('ch37-reparer', ORA, "cd $ORACLE_HOME/network/admin\nsed -i 's/, srv-paye//' sqlnet.ora\ngrep INVITED sqlnet.ora\nlsnrctl start | tail -n 1", [/pc-admin\)$/m, /^The command completed successfully$/m]),
  sql('ch37-register', 'ALTER SYSTEM REGISTER;', [/^System altered\.$/m]),
  root('ch37-repare-appli', APPLI, APPLICATION_SCRIPT, [/Dupin|ARRIVEE|arriv/i], { forbids: [/ORA-/] }),
  oracle('ch37-journal', ORA, `grep -A 4 'connection from ${HOSTS.visitor.address} rejected' ${LISTENER_LOG} | tail -n 5`, [/^Incoming connection from 192\.168\.60\.66 rejected/m, /\* 12546$/m]),
  oracle('ch37-compter', ORA, `grep rejected ${LISTENER_LOG} | cut -d' ' -f4 | sort | uniq -c`, [/^\s+\d+ 192\.168\.60\.10$/m, /^\s+\d+ 192\.168\.60\.66$/m]),
  root('ch37-lsnrctl-distance', APPLI, 'lsnrctl stop srv-ora', [/^TNS-01189: The listener could not authenticate the user$/m]),
  oracle('ch37-set', ORA, 'lsnrctl set log_status off', [/"log_status" set to OFF/]),
  oracle('ch37-restrictions', ORA, "echo 'ADMIN_RESTRICTIONS_LISTENER = ON' >> $ORACLE_HOME/network/admin/listener.ora\nlsnrctl reload | tail -n 1\nlsnrctl set log_status off | tail -n 1\nlsnrctl show log_status | tail -n 2", [/^TNS-12508: TNS:listener could not resolve the COMMAND given$/m, /"log_status" set to ON/]),
  oracle('ch37-vncr', ORA, 'lsnrctl show valid_node_checking_registration', [/"valid_node_checking_registration" set to $/m]),
  oracle('ch37-vncr-ecrire', ORA, "echo 'VALID_NODE_CHECKING_REGISTRATION_LISTENER = LOCAL' >> $ORACLE_HOME/network/admin/listener.ora\nlsnrctl reload | tail -n 1\nlsnrctl show valid_node_checking_registration | tail -n 2", [/"valid_node_checking_registration" set to LOCAL/]),
  visitor('ch37-nmap', `nmap -p 1521 ${HOSTS.oracle.address}`, [/^1521\/tcp\s+open\s+oracle-tns$/m]),
  oracle('ch37-exo-coffre', ORA, "cd $ORACLE_HOME/network/admin\nsed -i 's/pc-admin)/pc-admin, srv-coffre)/' sqlnet.ora\ngrep INVITED sqlnet.ora\nlsnrctl reload | tail -n 1", [/pc-admin, srv-coffre\)$/m, /^The command completed successfully$/m]),
  root('ch37-exo-coffre-test', HOSTS.vault.device, 'tnsping srv-ora/ORCL', [/^OK \(\d+ msec\)$/m], { tail: 1 }),
  visitor('ch37-exo-visiteur', `tnsping ${HOSTS.oracle.address}/ORCL`, [/^TNS-12547: TNS:lost contact$/m], { tail: 1 }),
  oracle('ch37-exo-set', ORA, 'lsnrctl set trc_level admin', [/^TNS-12508/m]),
];
