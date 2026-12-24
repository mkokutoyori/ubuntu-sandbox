import { BOOK_CHAPTERS } from './parts';
import { ALERT_LOG, APPLICATION_SCRIPT, HOSTS, SCRIPT_DIR, STARTING_LAB } from './plan';

export interface LabCheck {
  readonly device: string;
  readonly command: string;
  readonly expects: readonly RegExp[];
  readonly forbids?: readonly RegExp[];
}

const ORA = HOSTS.oracle.device;
const NO_LOSS = /(?<!\d)0% packet loss/;

export const asSysdba = (...statements: readonly string[]): string => `su - oracle -c "sqlplus -s / as sysdba" <<'SQL'\nSET HEADING OFF FEEDBACK OFF\n${statements.join('\n')}\nSQL`;
export const asUser = (logon: string, ...statements: readonly string[]): string => `sqlplus -s ${logon} <<'SQL'\nSET HEADING OFF FEEDBACK OFF\n${statements.join('\n')}\nSQL`;

const HOTEL_IS_OPEN: readonly LabCheck[] = [
  { device: HOSTS.admin.device, command: 'ping -c 2 srv-ora', expects: [NO_LOSS] },
  { device: HOSTS.vault.device, command: 'ping -c 2 srv-ora', expects: [NO_LOSS] },
  { device: ORA, command: asSysdba('SELECT name, open_mode FROM v$database;', 'SELECT COUNT(*) FROM hotel.reservations;'), expects: [/ORCL\s+READ WRITE/, /^\s+8$/m] },
];

const APPLICATION_WORKS: LabCheck = { device: HOSTS.application.device, command: APPLICATION_SCRIPT, expects: [/^Marc Lefort\s+101/m] };

const FRESH_HOTEL: readonly LabCheck[] = [
  { device: HOSTS.visitor.device, command: asUser(`tom/tom@${HOSTS.oracle.address}:1521/ORCL`, 'SELECT nom, carte FROM hotel.clients;'), expects: [/^Anne Dupin\s+4970-1012-3456-7890$/m] },
  { device: ORA, command: asSysdba("SELECT username FROM dba_users WHERE username IN ('SCOTT','HR','FCUBSLIVE');"), expects: [/^SCOTT$/m], forbids: [/^HR$/m, /^FCUBSLIVE$/m] },
];

const LAST_CHAPTER = 45;

interface Evidence {
  readonly from: number;
  readonly to: number;
  readonly check: LabCheck;
}

const counted = (from: number, to: number, label: string, source: string, count: number): Evidence => ({
  from, to, check: { device: ORA, command: asSysdba(`SELECT '${label} ' || COUNT(*) FROM ${source};`), expects: [new RegExp(`^${label} ${count}$`, 'm')] },
});

const EVIDENCE: readonly Evidence[] = [
  counted(9, 16, 'undo', "v$parameter WHERE name = 'undo_retention' AND value = '3600'", 1),
  counted(10, 16, 'espaces', "dba_tablespaces WHERE tablespace_name IN ('HOTEL_INDEX', 'HOTEL_FACTURES')", 2),
  counted(11, 16, 'passages', "dba_tables WHERE owner = 'HOTEL' AND table_name = 'PASSAGES'", 1),
  counted(12, 16, 'membres', 'v$logfile WHERE group# IN (1, 2, 3)', 6),
  counted(14, 16, 'lucie', "dba_tab_privs WHERE grantee = 'LUCIE' AND privilege = 'UPDATE' AND table_name = 'RESERVATIONS'", 1),
  { from: 15, to: 16, check: { device: ORA, command: `grep -c "ORA-1653" ${ALERT_LOG}\nls ${SCRIPT_DIR}/ronde.sh`, expects: [/^[1-9]\d*$/m, /ronde\.sh/], forbids: [/No such file/] } },
  counted(16, 16, 'jobs', "dba_scheduler_jobs WHERE owner = 'HOTEL' AND state = 'SCHEDULED'", 2),
  counted(18, 22, 'index', "dba_indexes WHERE owner = 'HOTEL' AND index_name = 'SEJOURS_CLIENT_DATE' AND status = 'VALID'", 1),
  counted(19, 22, 'statistiques', "dba_tab_statistics WHERE owner = 'HOTEL' AND table_name = 'DOSSIERS' AND num_rows = 70000", 1),
  counted(20, 22, 'awr', "dba_hist_baseline WHERE baseline_name = 'journee_normale'", 1),
  counted(21, 22, 'ecole', "dba_tables WHERE owner = 'ECOLE' AND table_name IN ('CHAMBRES', 'SEJOURS')", 2),
  counted(22, 22, 'plan', "dba_rsrc_plan_directives WHERE plan = 'PLAN_HOTEL'", 3),
  counted(23, 24, 'tom', "dba_users WHERE username IN ('TOM', 'SCOTT') AND account_status = 'OPEN'", 2),
  counted(25, LAST_CHAPTER, 'scott', "dba_users WHERE username = 'SCOTT'", 0),
  counted(25, 30, 'tom', "dba_users WHERE username = 'TOM' AND account_status = 'LOCKED'", 1),
  counted(26, LAST_CHAPTER, 'profils', "dba_profiles WHERE profile = 'PERSONNEL' AND resource_name = 'FAILED_LOGIN_ATTEMPTS' AND limit = '3'", 1),
  counted(28, LAST_CHAPTER, 'metiers', "dba_roles WHERE role IN ('RECEPTION', 'COMPTABILITE', 'DIRECTION', 'CLOTURE')", 4),
  counted(29, LAST_CHAPTER, 'astreinte', "v$pwfile_users WHERE username IN ('C_SAUVEGARDE', 'C_ASTREINTE')", 2),
  counted(30, LAST_CHAPTER, 'appli', "dba_users WHERE username = 'APPLI' AND profile = 'APPLICATION'", 1),
  counted(31, LAST_CHAPTER, 'tom', "dba_users WHERE username = 'TOM'", 0),
  { from: 31, to: LAST_CHAPTER, check: { device: ORA, command: asSysdba('CONNECT karim/"Neige-Bleue-26"', 'SELECT COUNT(*) FROM hotel.chambres;', 'SELECT * FROM hotel.factures;'), expects: [/^\s+8$/m, /ORA-00942/] } },
  counted(32, LAST_CHAPTER, 'vitrines', "dba_views WHERE owner = 'HOTEL' AND view_name IN ('CLIENTS_RECEPTION', 'FACTURES_A_PAYER', 'ANNUAIRE', 'BILAN')", 4),
  counted(33, LAST_CHAPTER, 'politiques', "dba_policies WHERE object_owner = 'HOTEL' AND object_name = 'EMPLOYES' AND enable = 'YES'", 2),
  counted(34, LAST_CHAPTER, 'masques', "redaction_columns WHERE object_owner = 'HOTEL' AND object_name = 'CLIENTS'", 2),
  counted(35, LAST_CHAPTER, 'coffre', "v$encrypted_tablespaces e JOIN v$tablespace t ON t.ts# = e.ts# WHERE t.name = 'HOTEL_DATA' AND e.encryptionalg = 'AES256'", 1),
  counted(36, LAST_CHAPTER, 'videurs', "dba_source WHERE owner = 'HOTEL' AND name IN ('LISTER_CLIENTS', 'COMPTER') AND text LIKE '%DBMS_ASSERT%'", 2),
  counted(37, LAST_CHAPTER, 'mailing', "dba_views WHERE owner = 'HOTEL' AND view_name = 'MAILING'", 1),
  { from: 38, to: 40, check: { device: HOSTS.visitor.device, command: `tnsping ${HOSTS.oracle.address}/ORCL`, expects: [/TNS-12547/], forbids: [/^OK/m] } },
  { from: 39, to: LAST_CHAPTER, check: { device: HOSTS.oracle.device, command: 'grep ENCRYPTION_SERVER /u01/app/oracle/product/19c/dbhome_1/network/admin/sqlnet.ora', expects: [/REQUIRED/] } },
  { from: 40, to: LAST_CHAPTER, check: { device: HOSTS.oracle.device, command: "sqlplus -s karim/'\"Neige-Bleue-26\"' <<< 'SELECT hotel.meteo FROM dual;'", expects: [/^Soleil, -4 degres/m] } },
  { from: 41, to: LAST_CHAPTER, check: { device: HOSTS.visitor.device, command: `tnsping ${HOSTS.oracle.address}/ORCL`, expects: [/TNS-12535/], forbids: [/^OK/m] } },
  counted(42, LAST_CHAPTER, 'surveillance', "audit_unified_enabled_policies WHERE policy_name IN ('APPLI_AILLEURS', 'GESTES_SYS')", 2),
  counted(43, LAST_CHAPTER, 'alarmes', "dba_audit_policies WHERE object_schema = 'HOTEL' AND enabled = 'YES'", 2),
  counted(44, LAST_CHAPTER, 'menage', "dba_audit_mgmt_cleanup_jobs WHERE job_name = 'MENAGE_AUDIT' AND job_status = 'ENABLED'", 1),
  { from: 44, to: LAST_CHAPTER, check: { device: HOSTS.vault.device, command: 'cat /var/log/audit-oracle.log', expects: [/OBJNAME:"LECTURE_CLIENTS"/] } },
  counted(45, LAST_CHAPTER, 'archivage', "v$database WHERE log_mode = 'ARCHIVELOG'", 1),
];

const evidenceFor = (chapter: number): readonly LabCheck[] => EVIDENCE.filter(({ from, to }) => from <= chapter && chapter <= to).map(({ check }) => check);

export const LAB_HEALTH: Readonly<Record<string, readonly LabCheck[]>> = {
  [STARTING_LAB]: [...HOTEL_IS_OPEN, APPLICATION_WORKS, ...FRESH_HOTEL],
  ...Object.fromEntries(BOOK_CHAPTERS.map((chapter) => [
    chapter.lab, [...HOTEL_IS_OPEN, APPLICATION_WORKS, ...(chapter.startsFromScratch ? FRESH_HOTEL : []), ...evidenceFor(chapter.number)],
  ])),
};
