set lines 170 pages 100 tab off
col owner format a10
col table_name format a24
col table_owner format a11
col synonym_name format a22
col object_name format a22
col object_type format a12
col view_name format a22
col column_name format a22
col data_type format a24
col collation format a15
col character_set_name format a8
col privilege format a10
col qualified_col_name format a22
col text_vc format a165
col sharing format a14
col evaluation_edition format a5
col db_link format a5
select view_name, text_length, text_vc from dba_views where owner = 'SYS' and view_name in ('V_$INSTANCE', 'GV_$INSTANCE', 'V_$ASM_CLIENT', 'V_$OPTION', 'GV_$PARAMETER') order by 1;
select synonym_name, table_owner, table_name, db_link, origin_con_id from dba_synonyms where owner = 'PUBLIC' and synonym_name in ('V$INSTANCE', 'GV$INSTANCE', 'DBA_USERS', 'USER_TABLES', 'CAT', 'CLU', 'COLS', 'DICT', 'IND', 'OBJ', 'RECYCLEBIN', 'SEQ', 'SYN', 'TABS', 'TAB', 'DUAL', 'AUDIT_ACTIONS', 'DBA_LOCKS', 'V$TEMPSEG_USAGE', 'UNIFIED_AUDIT_TRAIL') order by 1;
select count(*) from dba_views where view_name in ('V$INSTANCE', 'DBA_LOCKS', 'SYS.AUD$', 'AUD$', 'AUDIT_ACTIONS');
select owner, object_name, object_type from dba_objects where object_name = 'V$RMAN_STATUS' or object_name = 'GV$RMAN_STATUS' or object_name = 'V_$RMAN_STATUS' order by 2, 3;
