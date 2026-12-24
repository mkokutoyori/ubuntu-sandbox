import type { TutorialStep } from '@/labs/tutorial/engine';
import { oracleStepBuilders } from '@/labs/tutorial/oracleSteps';
import { HOSTS } from '../plan';

const ORA = HOSTS.oracle.device;
const PC = HOSTS.admin.device;
const APPLI = HOSTS.application.device;
const DATABASE = `//${HOSTS.oracle.address}:1521/ORCL`;
const VAULT = HOSTS.vault.device;
const { root, oracle, sql, logon } = oracleStepBuilders(ORA);
const AS_KARIM = 'CONNECT karim/"Neige-Bleue-26"';
const AS_LUCIE = 'CONNECT lucie/"Renne-Rouge-26"';
const AS_ODILE = 'CONNECT odile/"trois sapins dans la brume"';
const AS_APPLI = 'CONNECT appli/"Traineau-Rapide-1224"';
const AS_SYSDBA = 'CONNECT / AS SYSDBA';
const TRAIL_PAGE = ['SET LINESIZE 100 PAGESIZE 60', 'COLUMN heure FORMAT a5', 'COLUMN dbusername FORMAT a10', 'COLUMN userhost FORMAT a10', 'COLUMN action_name FORMAT a12', 'COLUMN object_name FORMAT a16', 'COLUMN sql_text FORMAT a50 WORD_WRAPPED', 'COLUMN politiques FORMAT a34 WORD_WRAPPED'].join('\n');
const FINE_PAGE = ['SET LINESIZE 100 PAGESIZE 60', 'COLUMN heure FORMAT a5', 'COLUMN db_user FORMAT a8', 'COLUMN sql_text FORMAT a50 WORD_WRAPPED'].join('\n');
const HOUR = "TO_CHAR(event_timestamp, 'HH24:MI') AS heure";

export const PART_SEVEN_STEPS: readonly TutorialStep[] = [
  sql('ch41-etat', "SELECT value FROM v$option WHERE parameter = 'Unified Auditing';\nSET LINESIZE 100\nCOLUMN policy_name FORMAT a20\nCOLUMN entity_name FORMAT a12\nSELECT policy_name, enabled_option, entity_name, success, failure\nFROM audit_unified_enabled_policies ORDER BY 1;", [/^FALSE$/m, /^ORA_LOGON_FAILURES\s+BY USER\s+ALL USERS\s+NO\s+YES$/m, /^ORA_SECURECONFIG\s+BY USER\s+ALL USERS\s+YES\s+YES$/m]),
  sql('ch41-usine', "SELECT audit_option FROM audit_unified_policies\nWHERE policy_name = 'ORA_SECURECONFIG' AND audit_option LIKE '%USER%';\nSELECT COUNT(*) FROM audit_unified_policies WHERE policy_name = 'ORA_SECURECONFIG';", [/^ALTER USER$/m, /^BECOME USER$/m, /^\s+4\d$/m]),
  { ...oracle('ch41-essais', PC, `for essai in neige noel; do\n  sqlplus -s -L karim/$essai@${DATABASE} < /dev/null | grep --color=never ORA-\ndone`, [/ORA-01017/]), user: 'user' },
  sql('ch41-echecs', `${TRAIL_PAGE}\nSELECT ${HOUR}, dbusername, userhost, action_name, return_code\nFROM unified_audit_trail\nWHERE action_name = 'LOGON' AND return_code <> 0\nORDER BY event_timestamp;`, [/^\d\d:\d\d KARIM\s+pc-admin\s+LOGON\s+1017$/m]),
  sql('ch41-politique', "CREATE AUDIT POLICY lecture_clients ACTIONS SELECT ON hotel.clients;\nAUDIT POLICY lecture_clients;", [/^Audit policy created\.$/m, /^Audit succeeded\.$/m]),
  sql('ch41-lectures', `${AS_KARIM}\nSELECT nom FROM hotel.clients;\nSELECT nom FROM hotel.clients_reception WHERE nom LIKE 'A%';\n${AS_LUCIE}\nSELECT carte FROM hotel.clients WHERE nom LIKE 'A%';\n${AS_SYSDBA}\nSELECT carte FROM hotel.clients WHERE nom LIKE 'A%';`, [/ORA-00942/, /^\*{4}-\*{4}-\*{4}-7890$/m, /^4970-1012-3456-7890$/m]),
  sql('ch41-piste', `${TRAIL_PAGE}\nSELECT ${HOUR}, dbusername, object_name, return_code, sql_text\nFROM unified_audit_trail\nWHERE unified_audit_policies LIKE '%LECTURE_CLIENTS%'\nORDER BY event_timestamp;`, [/^\d\d:\d\d KARIM\s+CLIENTS\s+2004 SELECT nom FROM hotel\.clients$/m, /^\d\d:\d\d KARIM\s+CLIENTS\s+0 SELECT nom FROM hotel\.clients_reception/m, /^\d\d:\d\d LUCIE\s+CLIENTS\s+0/m, /^\d\d:\d\d SYS\s+CLIENTS\s+0/m]),
  sql('ch41-sauf-appli', "AUDIT POLICY lecture_clients EXCEPT appli;\nNOAUDIT POLICY lecture_clients;\nAUDIT POLICY lecture_clients EXCEPT appli;\nCOLUMN policy_name FORMAT a18\nCOLUMN entity_name FORMAT a12\nSELECT policy_name, enabled_option, entity_name FROM audit_unified_enabled_policies\nWHERE policy_name = 'LECTURE_CLIENTS';", [/ORA-46350: Audit policy LECTURE_CLIENTS already applied with the BY clause\./, /^LECTURE_CLIENTS\s+EXCEPT USER\s+APPLI$/m]),
  sql('ch41-ailleurs', `CREATE AUDIT POLICY appli_ailleurs ACTIONS ALL\n  WHEN 'SYS_CONTEXT(''USERENV'', ''IP_ADDRESS'') IS NULL
     OR SYS_CONTEXT(''USERENV'', ''IP_ADDRESS'') <> ''${HOSTS.application.address}'''\n  EVALUATE PER SESSION;\nAUDIT POLICY appli_ailleurs BY appli;`, [/^Audit policy created\.$/m, /^Audit succeeded\.$/m]),
  logon('ch41-appli-chez-elle', APPLI, 'user', `appli/"Traineau-Rapide-1224"@${DATABASE}`, "SELECT COUNT(*) FROM hotel.clients;", [/^\s+7$/m]),
  sql('ch41-appli-en-balade', `${AS_APPLI}\nSELECT nom FROM hotel.clients WHERE nom LIKE 'A%';`, [/^Anne Dupin$/m]),
  sql('ch41-verdict', `${TRAIL_PAGE}\nSELECT ${HOUR}, userhost, action_name, sql_text\nFROM unified_audit_trail\nWHERE dbusername = 'APPLI'\n  AND object_name = 'CLIENTS'\nORDER BY event_timestamp;`, [/^\d\d:\d\d srv-ora\s+SELECT\s+SELECT nom FROM hotel\.clients/m], { forbids: [/srv-appli/] }),
  sql('ch41-sys', `CREATE AUDIT POLICY gestes_sys ACTIONS ALL ONLY TOPLEVEL;\nAUDIT POLICY gestes_sys BY sys;\nAUDIT POLICY ora_account_mgmt;\n${AS_SYSDBA}\nALTER USER karim ACCOUNT LOCK;\nALTER USER karim ACCOUNT UNLOCK;\n${TRAIL_PAGE}\nSELECT ${HOUR}, sql_text, unified_audit_policies AS politiques\nFROM unified_audit_trail\nWHERE action_name = 'ALTER USER' AND sql_text LIKE '%karim%'\nORDER BY event_timestamp;`, [/^\d\d:\d\d ALTER USER karim ACCOUNT LOCK\s+ORA_SECURECONFIG,$/m, /ORA_ACCOUNT_MGMT, GESTES_SYS/]),
  sql('ch41-effacer', 'DELETE FROM unified_audit_trail;\nTRUNCATE TABLE audsys.aud$unified;\nDROP TABLE audsys.aud$unified;\nDROP AUDIT POLICY lecture_clients;', [/ORA-01732/, /ORA-46385: DML and DDL operations are not allowed on table\s+"AUDSYS"\."AUD\$UNIFIED"\./, /ORA-46361: Audit policy cannot be dropped as it is currently enabled\./]),
  sql('ch41-odile', `GRANT audit_viewer TO odile;\n${AS_ODILE}\nCOLUMN dbusername FORMAT a10\nSELECT dbusername, COUNT(*) FROM unified_audit_trail\nWHERE object_name = 'CLIENTS' AND action_name = 'SELECT'\nGROUP BY dbusername ORDER BY 1;\nDELETE FROM unified_audit_trail;\nNOAUDIT POLICY lecture_clients;`, [/^KARIM\s+\d+$/m, /^LUCIE\s+\d+$/m, /ORA-01031/]),
  sql('ch41-exports', "CREATE AUDIT POLICY exports_datapump ACTIONS COMPONENT = DATAPUMP EXPORT;\nAUDIT POLICY exports_datapump;", [/^Audit policy created\.$/m, /^Audit succeeded\.$/m]),
  oracle('ch41-export-pris', ORA, "expdp \\\"/ as sysdba\\\" tables=hotel.factures dumpfile=curieux.dmp nologfile=y \\\n  encryption_password=\"Edelweiss-26\" > /dev/null 2>&1\nsqlplus -s / as sysdba <<'FIN'\nSET LINESIZE 100\nCOLUMN dbusername FORMAT a10\nCOLUMN action_name FORMAT a12\nCOLUMN dp_text_parameters1 FORMAT a50\nSELECT dbusername, action_name, dp_text_parameters1\nFROM unified_audit_trail WHERE audit_type = 'Datapump';\nFIN\nrm /u01/app/oracle/admin/ORCL/dpdump/curieux.dmp", [/^SYS\s+EXPORT\s+JOB_TYPE=TABLE/m]),

  sql('ch42-politique', "BEGIN\n  DBMS_FGA.ADD_POLICY(\n    object_schema => 'HOTEL',\n    object_name   => 'CLIENTS',\n    policy_name   => 'CARTE_REGARDEE',\n    audit_column  => 'CARTE');\nEND;\n/", [/^PL\/SQL procedure successfully completed\.$/m]),
  sql('ch42-lectures', `${AS_KARIM}\nSELECT nom, courriel FROM hotel.clients_reception WHERE nom LIKE 'A%';\nSELECT nom, carte FROM hotel.clients_reception WHERE nom LIKE 'A%';\n${AS_LUCIE}\nSELECT COUNT(*) FROM hotel.clients;\nSELECT nom FROM hotel.clients WHERE carte LIKE '4970%';`, [/^Anne Dupin\s+\*{4}-\*{4}-\*{4}-7890$/m, /^Anne Dupin$/m, /^\s+7$/m]),
  sql('ch42-piste', `${FINE_PAGE}\nSELECT TO_CHAR(timestamp, 'HH24:MI') AS heure, db_user, sql_text\nFROM dba_fga_audit_trail ORDER BY extended_timestamp;`, [/^\d\d:\d\d KARIM\s+SELECT nom, carte FROM hotel\.clients_reception/m, /^\d\d:\d\d LUCIE\s+SELECT nom FROM hotel\.clients WHERE carte LIKE/m], { forbids: [/courriel/, /COUNT/] }),
  logon('ch42-valeur', APPLI, 'user', `appli/"Traineau-Rapide-1224"@${DATABASE}`, "VARIABLE c VARCHAR2(19)\nEXEC :c := '4970-1012-3456-7890'\nSELECT nom FROM hotel.clients WHERE carte = :c;", [/^Anne Dupin$/m]),
  sql('ch42-valeur-piste', `${FINE_PAGE}\nCOLUMN sql_bind FORMAT a28\nSELECT db_user, sql_text, sql_bind\nFROM dba_fga_audit_trail WHERE db_user = 'APPLI';`, [/#1\(19\):4970-1012-3456-7890/]),
  sql('ch42-alarme', "CREATE TABLE hotel.alertes (quand DATE, qui VARCHAR2(30), politique VARCHAR2(30));\nCREATE OR REPLACE PROCEDURE hotel.sonner(\n  proprietaire VARCHAR2, objet VARCHAR2, politique VARCHAR2) AS\n  PRAGMA AUTONOMOUS_TRANSACTION;\nBEGIN\n  INSERT INTO hotel.alertes\n  VALUES (SYSDATE, SYS_CONTEXT('USERENV', 'SESSION_USER'), politique);\n  COMMIT;\nEND;\n/", [/^Table created\.$/m, /^Procedure created\.$/m]),
  sql('ch42-brancher', "EXEC DBMS_FGA.DROP_POLICY('HOTEL', 'CLIENTS', 'CARTE_REGARDEE')\nBEGIN\n  DBMS_FGA.ADD_POLICY(\n    object_schema   => 'HOTEL',\n    object_name     => 'CLIENTS',\n    policy_name     => 'CARTE_REGARDEE',\n    audit_column    => 'CARTE',\n    audit_condition => 'SYS_CONTEXT(''USERENV'', ''SESSION_USER'') <> ''APPLI''',\n    audit_trail     => DBMS_FGA.DB,\n    handler_schema  => 'HOTEL',\n    handler_module  => 'SONNER');\nEND;\n/", [/^PL\/SQL procedure successfully completed\.$/m]),
  sql('ch42-sonnerie', `${AS_APPLI}\nSELECT carte FROM hotel.clients WHERE nom LIKE 'A%';\n${AS_LUCIE}\nSELECT carte FROM hotel.clients WHERE nom LIKE 'A%';\n${AS_SYSDBA}\nCOLUMN qui FORMAT a10\nSELECT TO_CHAR(quand, 'HH24:MI') AS heure, qui, politique FROM hotel.alertes;`, [/^\d\d:\d\d LUCIE\s+CARTE_REGARDEE$/m], { forbids: [/^\d\d:\d\d APPLI/m] }),
  sql('ch42-en-panne', `ALTER TABLE hotel.alertes RENAME TO vieilles_alertes;\n${AS_LUCIE}\nSELECT nom, carte FROM hotel.clients;\nSELECT nom FROM hotel.clients WHERE nom LIKE 'A%';`, [/ORA-28144: Failed to execute fine-grained audit handler/, /HOTEL\.SONNER/, /^Anne Dupin$/m]),
  sql('ch42-reparer', `ALTER TABLE hotel.vieilles_alertes RENAME TO alertes;\n${AS_LUCIE}\nSELECT nom, carte FROM hotel.clients WHERE nom LIKE 'A%';`, [/^Table altered\.$/m, /^Anne Dupin\s+\S+7890$/m]),
  sql('ch42-prix', "BEGIN\n  DBMS_FGA.ADD_POLICY(\n    object_schema   => 'HOTEL',\n    object_name     => 'CHAMBRES',\n    policy_name     => 'PRIX_TOUCHE',\n    audit_column    => 'PRIX_NUIT',\n    statement_types => 'UPDATE');\nEND;\n/", [/^PL\/SQL procedure successfully completed\.$/m]),
  sql('ch42-prix-essai', `GRANT UPDATE ON hotel.chambres TO lucie;\nGRANT SELECT ON hotel.chambres TO lucie;\n${AS_LUCIE}\nSELECT prix_nuit FROM hotel.chambres WHERE chambre_id = 101;\nUPDATE hotel.chambres SET prix_nuit = 5 WHERE chambre_id = 101;\nROLLBACK;\n${AS_SYSDBA}\nREVOKE UPDATE, SELECT ON hotel.chambres FROM lucie;`, [/^\s+68$/m, /^1 row updated\.$/m, /^Revoke succeeded\.$/m]),
  sql('ch42-prix-piste', `${FINE_PAGE}\nCOLUMN statement_type HEADING 'TYPE'\nSELECT db_user, statement_type, sql_text FROM dba_fga_audit_trail\nWHERE policy_name = 'PRIX_TOUCHE';\nCOLUMN object_name FORMAT a10\nCOLUMN policy_name FORMAT a16\nCOLUMN policy_column FORMAT a14\nSELECT object_name, policy_name, enabled, policy_column, sel, upd\nFROM dba_audit_policies ORDER BY 1;`, [/^LUCIE\s+UPDATE\s+UPDATE hotel\.chambres SET prix_nuit = 5/m, /^CHAMBRES\s+PRIX_TOUCHE\s+YES\s+PRIX_NUIT\s+NO\s+YES$/m, /^CLIENTS\s+CARTE_REGARDEE\s+YES\s+CARTE\s+YES\s+NO$/m]),

  sql('ch43-etat', `SELECT COUNT(*) FROM unified_audit_trail;\nSET LINESIZE 100\nCOLUMN parameter_name FORMAT a22\nCOLUMN parameter_value FORMAT a18\nCOLUMN audit_trail FORMAT a22\nSELECT parameter_name, parameter_value, audit_trail\nFROM dba_audit_mgmt_config_params\nWHERE audit_trail = 'UNIFIED AUDIT TRAIL';`, [/^DB AUDIT TABLESPACE\s+SYSAUX\s+UNIFIED AUDIT TRAIL$/m]),
  sql('ch43-tablespace', "CREATE TABLESPACE audit_data\n  DATAFILE '/u01/app/oracle/oradata/ORCL/audit01.dbf'\n  SIZE 50M AUTOEXTEND ON NEXT 50M MAXSIZE 2G;\nBEGIN\n  DBMS_AUDIT_MGMT.SET_AUDIT_TRAIL_LOCATION(\n    DBMS_AUDIT_MGMT.AUDIT_TRAIL_UNIFIED, 'AUDIT_DATA');\nEND;\n/\nSELECT parameter_value FROM dba_audit_mgmt_config_params\nWHERE parameter_name = 'DB AUDIT TABLESPACE'\n  AND audit_trail = 'UNIFIED AUDIT TRAIL';", [/^Tablespace created\.$/m, /^AUDIT_DATA$/m]),
  root('ch43-coffre', VAULT, "cat > /etc/rsyslog.d/10-audit-oracle.conf <<'FIN'\nmodule(load=\"imudp\")\ninput(type=\"imudp\" port=\"514\")\nlocal5.*  /var/log/audit-oracle.log\nFIN\nsystemctl restart rsyslog\nss -lun | grep --color=never 514", [/0\.0\.0\.0:514/]),
  root('ch43-envoi', ORA, `echo 'local5.*  @${HOSTS.vault.address}:514' > /etc/rsyslog.d/60-audit-oracle.conf\nsystemctl restart rsyslog\nlogger -p local5.notice 'essai de liaison'`, [/^/]),
  root('ch43-liaison', VAULT, 'cat /var/log/audit-oracle.log', [/srv-ora \S+: essai de liaison$/m]),
  sql('ch43-parametre', "ALTER SYSTEM SET unified_audit_systemlog = 'LOCAL5.NOTICE' SCOPE = SPFILE;\nSHUTDOWN IMMEDIATE\nSTARTUP\nSHOW PARAMETER unified_audit_systemlog\nSELECT COUNT(carte) FROM hotel.clients;", [/^System altered\.$/m, /^Database opened\.$/m, /^unified_audit_systemlog\s+string\s+LOCAL5\.NOTICE$/m, /^\s+6$/m]),
  sql('ch43-intrus', "NOAUDIT POLICY lecture_clients;\nSELECT carte FROM hotel.clients WHERE nom LIKE 'A%';\nAUDIT POLICY lecture_clients EXCEPT appli;", [/^Noaudit succeeded\.$/m, /^Audit succeeded\.$/m]),
  root('ch43-lire', VAULT, "grep --color=never -o 'DBUSER.*' /var/log/audit-oracle.log | tail -n 4\nls -l /var/log/audit-oracle.log", [/DBUSER:"SYS" CURUSER:"SYS" ACTION:"\d+" RETCODE:"0" SCHEMA:"[^"]*" OBJNAME:"LECTURE_CLIENTS"/, /syslog\s+adm/]),
  sql('ch43-numeros', "SELECT action, name FROM audit_actions\nWHERE action IN (3, 30, 31, 43, 100, 101) ORDER BY 1;", [/^\s+100 LOGON$/m, /^\s+31 NOAUDIT OBJECT$/m]),
  sql('ch43-archiver', "CREATE TABLE archives.piste_audit AS\n  SELECT event_timestamp, dbusername, userhost, action_name,\n         object_schema, object_name, return_code, unified_audit_policies\n  FROM unified_audit_trail;\nSELECT COUNT(*) FROM archives.piste_audit;", [/^Table created\.$/m]),
  sql('ch43-purger', "DECLARE\n  derniere TIMESTAMP;\nBEGIN\n  SELECT MAX(event_timestamp) INTO derniere FROM archives.piste_audit;\n  DBMS_AUDIT_MGMT.SET_LAST_ARCHIVE_TIMESTAMP(\n    DBMS_AUDIT_MGMT.AUDIT_TRAIL_UNIFIED, derniere);\n  DBMS_AUDIT_MGMT.CLEAN_AUDIT_TRAIL(\n    DBMS_AUDIT_MGMT.AUDIT_TRAIL_UNIFIED, use_last_arch_timestamp => TRUE);\nEND;\n/\nSELECT COUNT(*) FROM unified_audit_trail;\nSET LINESIZE 100\nCOLUMN dbusername FORMAT a10\nCOLUMN action_name FORMAT a12\nCOLUMN object_name FORMAT a16\nSELECT dbusername, action_name, object_name FROM unified_audit_trail\nWHERE object_name = 'DBMS_AUDIT_MGMT';", [/^PL\/SQL procedure successfully completed\.$/m, /^SYS\s+EXECUTE\s+DBMS_AUDIT_MGMT$/m]),
  sql('ch43-menage', "BEGIN\n  DBMS_AUDIT_MGMT.CREATE_PURGE_JOB(\n    audit_trail_type           => DBMS_AUDIT_MGMT.AUDIT_TRAIL_UNIFIED,\n    audit_trail_purge_interval => 24,\n    audit_trail_purge_name     => 'MENAGE_AUDIT',\n    use_last_arch_timestamp    => TRUE);\nEND;\n/\nSET LINESIZE 100\nCOLUMN job_name FORMAT a14\nCOLUMN job_frequency FORMAT a24\nCOLUMN audit_trail FORMAT a20\nSELECT job_name, job_status, audit_trail, job_frequency\nFROM dba_audit_mgmt_cleanup_jobs;", [/^MENAGE_AUDIT\s+ENABLED\s+UNIFIED AUDIT TRAIL\s+FREQ=HOURLY;INTERVAL=24$/m]),
  sql('ch43-exo-refus', "EXEC DBMS_AUDIT_MGMT.CLEAN_AUDIT_TRAIL(DBMS_AUDIT_MGMT.AUDIT_TRAIL_FGA_STD, FALSE)", [/ORA-46258: Cleanup not initialized for the audit trail/]),
  sql('ch43-exo', "CREATE TABLE archives.piste_fine AS\n  SELECT timestamp, db_user, policy_name, object_name FROM dba_fga_audit_trail;\nEXEC DBMS_AUDIT_MGMT.INIT_CLEANUP(DBMS_AUDIT_MGMT.AUDIT_TRAIL_FGA_STD, 24)\nEXEC DBMS_AUDIT_MGMT.CLEAN_AUDIT_TRAIL(DBMS_AUDIT_MGMT.AUDIT_TRAIL_FGA_STD, FALSE)\nSELECT COUNT(*) FROM dba_fga_audit_trail;\nSELECT COUNT(*) FROM archives.piste_fine;", [/^\s+0$/m, /^Table created\.$/m]),

  sql('ch44-version', "SELECT banner_full FROM v$version;\nSELECT version, version_full FROM v$instance;", [/^Version 19\.3\.0\.0\.0$/m, /^19\.0\.0\.0\.0\s+19\.3\.0\.0\.0$/m]),
  oracle('ch44-opatch', ORA, '$ORACLE_HOME/OPatch/opatch lspatches', [/^29517242;Database Release Update : 19\.3\.0\.0\.190416 \(29517242\)$/m, /^OPatch succeeded\.$/m]),
  oracle('ch44-bugs', ORA, "cd $ORACLE_HOME/OPatch\n./opatch lspatches -id 29517242 > /tmp/ru.txt\ngrep --color=never date_of_patch /tmp/ru.txt\ngrep -c '^bug:' /tmp/ru.txt\ngrep --color=never -E 'PASSWORD|DECRYPT|CVE' /tmp/ru.txt | cut -c1-90", [/^date_of_patch:17 Apr 2019/m, /^545$/m, /^bug:29192685, SCRIPTS GENERATED BY DBCA CONTAIN PASSWORDS/m]),
  sql('ch44-registre', "SET LINESIZE 100\nCOLUMN description FORMAT a54\nCOLUMN action FORMAT a7\nCOLUMN status FORMAT a8\nSELECT patch_id, action, status, description FROM dba_registry_sqlpatch;", [/^\s*29517242 APPLY\s+SUCCESS\s+Database Release Update : 19\.3\.0\.0\.190416 \(29517242\)$/m]),
  oracle('ch44-datapatch', ORA, '$ORACLE_HOME/OPatch/datapatch -verbose', [/19\.3\.0\.0\.0 Release_Update 190410122720: Installed/, /No release update patches need to be installed/]),
  sql('ch44-composants', "SET PAGESIZE 30 LINESIZE 100\nCOLUMN comp_name FORMAT a38\nCOLUMN version_full FORMAT a12\nSELECT comp_name, version_full, status FROM dba_registry ORDER BY 1;", [/^Oracle Real Application Clusters\s+19\.3\.0\.0\.0\s+OPTION OFF$/m, /^15 rows selected\.$/m]),
  sql('ch44-filet-refus', "CREATE RESTORE POINT avant_correctif GUARANTEE FLASHBACK DATABASE;", [/ORA-38784/, /ORA-38785: Media recovery must be enabled for guaranteed restore point\./]),
  sql('ch44-archivage', "SHUTDOWN IMMEDIATE\nSTARTUP MOUNT\nALTER DATABASE ARCHIVELOG;\nALTER DATABASE OPEN;\nSELECT log_mode FROM v$database;\nSELECT COUNT(carte) FROM hotel.clients;", [/^Database mounted\.$/m, /^ARCHIVELOG$/m, /^\s+6$/m]),
  sql('ch44-filet', "CREATE RESTORE POINT avant_correctif GUARANTEE FLASHBACK DATABASE;\nCOLUMN name FORMAT a18\nSELECT name, guarantee_flashback_database AS garanti FROM v$restore_point;\nSELECT owner, object_name, object_type FROM dba_objects WHERE status = 'INVALID';", [/^Restore point created\.$/m, /^AVANT_CORRECTIF\s+YES$/m]),
  oracle('ch44-vide', ORA, 'mkdir -p /tmp/correctif && cd /tmp/correctif\n$ORACLE_HOME/OPatch/opatch apply\necho "code de retour : $?"', [/ZOP-51/, /^code de retour : 135$/m]),
  sql('ch44-retrait', "DROP RESTORE POINT avant_correctif;\nSELECT COUNT(*) FROM v$restore_point;", [/^Restore point dropped\.$/m, /^\s+0$/m]),
  oracle('ch44-exo', ORA, "cat > ~/correctifs.sh <<'FIN'\n#!/bin/bash\nmaison=$($ORACLE_HOME/OPatch/opatch lspatches | grep 'Database Release Update' | cut -d';' -f1)\nbase=$(sqlplus -s / as sysdba <<'SQL'\nSET PAGESIZE 0 FEEDBACK OFF\nSELECT TRIM(patch_id) FROM dba_registry_sqlpatch\nWHERE patch_type = 'RU' AND status = 'SUCCESS'\nORDER BY action_time DESC FETCH FIRST 1 ROW ONLY;\nSQL\n)\necho \"maison : $maison, base : $base\"\nif [ \"$maison\" = \"$base\" ]; then echo \"d'accord\"; else echo \"ALERTE : datapatch oublie ?\"; exit 1; fi\nFIN\nchmod 750 ~/correctifs.sh\n~/correctifs.sh", [/^maison : 29517242, base : 29517242$/m, /^d'accord$/m]),

  { ...oracle('ch45-vol', PC, `cat > vol.sql <<'FIN'
SET SERVEROUTPUT ON FEEDBACK OFF
DECLARE
  devine VARCHAR2(19);
  trouve NUMBER;
BEGIN
  FOR victime IN (SELECT nom FROM hotel.clients WHERE nom LIKE 'A%' OR nom LIKE 'P%') LOOP
    devine := '';
    WHILE NVL(LENGTH(devine), 0) < 19 LOOP
      FOR essai IN 1 .. 11 LOOP
        SELECT COUNT(*) INTO trouve FROM hotel.clients
        WHERE nom = victime.nom AND carte LIKE devine || SUBSTR('0123456789-', essai, 1) || '%';
        IF trouve = 1 THEN
          devine := devine || SUBSTR('0123456789-', essai, 1);
          EXIT;
        END IF;
      END LOOP;
    END LOOP;
    DBMS_OUTPUT.PUT_LINE(victime.nom || ' ' || devine);
  END LOOP;
END;
/
EXEC hotel.encaisser(4)
EXIT
FIN
for annee in 24 25 26; do
  sqlplus -s -L lucie/"Renne-Rouge-$annee"@${DATABASE} @vol.sql | grep --color=never -v '^ERROR'
done`, [/^Anne Dupin 4970-1012-3456-7890$/m, /^Paul Roche 4970-2023-4567-8901$/m]), user: 'user' },
  oracle('ch45-geler', ORA, `mkdir -p ~/enquete && cd ~/enquete
cp /u01/app/oracle/diag/tnslsnr/srv-ora/listener/trace/listener.log .
cat > piste.sql <<'FIN'
SET MARKUP CSV ON
SET FEEDBACK OFF TERMOUT OFF
SPOOL piste.csv
SELECT event_timestamp, dbusername, os_username, userhost, action_name, object_name, return_code, sql_text, sql_binds
FROM unified_audit_trail ORDER BY event_timestamp;
SPOOL OFF
EXIT
FIN
sqlplus -s / as sysdba @piste.sql
sha256sum listener.log piste.csv | tee empreintes.txt
wc -l piste.csv`, [/^[0-9a-f]{64} {2}piste\.csv$/m, /^\d{3,} piste\.csv$/m]),
  sql('ch45-qui', `${TRAIL_PAGE}\nCOLUMN os_username FORMAT a8\nSELECT TO_CHAR(event_timestamp, 'HH24:MI') AS heure, dbusername, os_username, userhost, return_code\nFROM unified_audit_trail\nWHERE action_name = 'LOGON' AND userhost = 'pc-admin' AND event_timestamp > SYSTIMESTAMP - INTERVAL '1' HOUR\nORDER BY event_timestamp;`, [/LUCIE\s+user\s+pc-admin\s+1017$/m]),
  root('ch45-porte', ORA, "grep --color=never 'HOST=pc-admin' ~oracle/enquete/listener.log | tail -n 3 | cut -c1-150", [/HOST=pc-admin/]),
  sql('ch45-lu', `${TRAIL_PAGE}\nSELECT sql_text, COUNT(*) AS fois\nFROM (SELECT TO_CHAR(sql_text) AS sql_text FROM unified_audit_trail\n      WHERE dbusername = 'LUCIE' AND userhost = 'pc-admin' AND action_name = 'SELECT')\nGROUP BY sql_text;`, [/:B3/, /\s231$/m]),
  sql('ch45-valeurs', `SET LINESIZE 100 PAGESIZE 60\nCOLUMN sql_binds FORMAT a70\nSELECT sql_binds FROM unified_audit_trail\nWHERE dbusername = 'LUCIE' AND userhost = 'pc-admin' AND sql_binds LIKE '%Dupin%'\nORDER BY event_timestamp DESC FETCH FIRST 5 ROWS ONLY;`, [/Anne Dupin #2\(18\):4970-1012-3456-789 /]),
  sql('ch45-victimes', `COLUMN victime FORMAT a20\nSELECT REGEXP_SUBSTR(TO_CHAR(sql_binds), ':([^#]+) #2', 1, 1, NULL, 1) AS victime,\n       COUNT(*) AS essais,\n       MAX(TO_NUMBER(REGEXP_SUBSTR(TO_CHAR(sql_binds), '#2.([0-9]+)', 1, 1, NULL, 1))) AS chiffres_connus\nFROM unified_audit_trail\nWHERE dbusername = 'LUCIE' AND userhost = 'pc-admin' AND sql_binds IS NOT NULL\nGROUP BY REGEXP_SUBSTR(TO_CHAR(sql_binds), ':([^#]+) #2', 1, 1, NULL, 1);`, [/^Anne Dupin\s+\d+\s+18$/m, /^Paul Roche\s+\d+\s+18$/m]),
  sql('ch45-modifie', `SET LINESIZE 100\nCOLUMN quand FORMAT a10\nSELECT facture_id, payee, versions_operation AS op, TO_CHAR(versions_starttime, 'HH24:MI:SS') AS quand\nFROM hotel.factures VERSIONS BETWEEN SCN MINVALUE AND MAXVALUE\nWHERE facture_id = 4\nORDER BY versions_startscn NULLS FIRST;`, [/^\s+4 N/m, /^\s+4 O U/m]),
  sql('ch45-compte-base', `SELECT COUNT(*) FROM unified_audit_trail\nWHERE dbusername = 'LUCIE' AND userhost = 'pc-admin' AND action_name = 'SELECT';`, [/^\s+232$/m]),
  root('ch45-compte-coffre', VAULT, `grep --color=never 'DBUSER:"LUCIE"' /var/log/audit-oracle.log | grep -c 'ACTION:"3"'`, [/^232$/m]),
  sql('ch45-stop', `ALTER USER lucie ACCOUNT LOCK;\nCOLUMN username FORMAT a10\nCOLUMN machine FORMAT a12\nSELECT sid, serial#, username, machine FROM v$session WHERE username = 'LUCIE';`, [/^User altered\.$/m, /^no rows selected$/m]),
  sql('ch45-cause', `SET LINESIZE 100\nCOLUMN grantee FORMAT a14\nCOLUMN table_name FORMAT a20\nCOLUMN column_name FORMAT a12\nSELECT p.grantee, p.table_name, p.privilege\nFROM dba_tab_privs p JOIN dba_tab_columns c ON c.owner = p.owner AND c.table_name = p.table_name\nWHERE p.owner = 'HOTEL' AND c.column_name = 'CARTE' AND p.privilege = 'SELECT'\nORDER BY 1, 2;`, [/^COMPTABILITE\s+CLIENTS\s+SELECT$/m, /^RECEPTION\s+CLIENTS_RECEPTION\s+SELECT$/m]),
  sql('ch45-repare', `CREATE VIEW hotel.clients_compta AS\n  SELECT client_id, nom, courriel FROM hotel.clients;\nGRANT SELECT ON hotel.clients_compta TO comptabilite;\nREVOKE SELECT ON hotel.clients FROM comptabilite;\nCREATE OR REPLACE VIEW hotel.clients_reception AS\n  SELECT client_id, nom, courriel FROM hotel.clients;`, [/^View created\.$/m, /^Revoke succeeded\.$/m]),
  sql('ch45-lucie', `ALTER USER lucie IDENTIFIED BY "mes vaches broutent du basilic" ACCOUNT UNLOCK;`, [/^User altered\.$/m]),
  { ...oracle('ch45-rejoue', PC, `sqlplus -s -L 'lucie/"mes vaches broutent du basilic"'@${DATABASE} @vol.sql | head -n 12`, [/ORA-00942/]), user: 'user' },
  sql('ch45-travail', `CONNECT lucie/"mes vaches broutent du basilic"\nSELECT nom, courriel FROM hotel.clients_compta WHERE client_id = 1;\nSELECT facture_id, montant FROM hotel.factures_a_payer;`, [/^Connected\.$/m, /^Anne Dupin/m]),
  sql('ch45-facture', `SELECT facture_id, payee FROM hotel.factures WHERE facture_id = 4;\nUPDATE hotel.factures SET payee = 'N' WHERE facture_id = 4;\nCOMMIT;`, [/^1 row updated\.$/m, /^Commit complete\.$/m]),
  sql('ch45-alarme', `COLUMN qui FORMAT a10\nSELECT TO_CHAR(quand, 'HH24:MI') AS minute, qui, COUNT(*) AS sonneries\nFROM hotel.alertes\nGROUP BY TO_CHAR(quand, 'HH24:MI'), qui\nHAVING COUNT(*) > 20;`, [/LUCIE\s+\d+$/m]),
];
