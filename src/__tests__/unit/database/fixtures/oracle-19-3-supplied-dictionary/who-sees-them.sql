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
select column_name, column_id, segment_column_id, internal_column_id, hidden_column, virtual_column, global_stats, user_stats, sensitive_column, identity_column, default_on_null, collation, num_nulls, sample_size, qualified_col_name from dba_tab_cols where table_name = 'V_$INSTANCE' and column_id < 3;
select owner, object_name, object_type from dba_objects where object_name in ('AUD$','UNIFIED_AUDIT_TRAIL','FGA_LOG$','AUDIT_ACTIONS','SYSTEM_PRIVILEGE_MAP','DBA_LOCK','DBA_LOCKS','V$TEMPSEG_USAGE','V_$TEMPSEG_USAGE','V$OBJECT_USAGE','DICTIONARY','TAB','CAT','DBA_DV_REALM','X$KSPPI') and owner <> 'SYSTEM' order by 2, 1, 3;
select status, temporary, generated, secondary, namespace, oracle_maintained, sharing, editionable, application from dba_objects where object_name = 'V$INSTANCE';
select status, temporary, generated, secondary, namespace, oracle_maintained, sharing, editionable, application from dba_objects where object_name = 'V_$INSTANCE';
select status, temporary, generated, secondary, namespace, oracle_maintained, sharing, editionable, application from dba_objects where object_name = 'DBA_USERS' order by object_type;
select * from dba_synonyms where synonym_name = 'V$INSTANCE';
create user zcu identified by "Zcu_12345";
grant create session to zcu;
connect zcu/Zcu_12345
select object_name, object_type, owner from all_objects where object_name in ('DBA_USERS','V$INSTANCE','V_$INSTANCE','USER_USERS','ALL_USERS','V$VERSION','V_$VERSION') order by 1, 2;
select view_name from all_views where view_name in ('DBA_USERS','V_$INSTANCE','USER_USERS','V_$VERSION') order by 1;
select synonym_name from all_synonyms where synonym_name in ('DBA_USERS','V$INSTANCE','USER_USERS','V$VERSION') order by 1;
select table_name, count(*) from all_tab_columns where table_name in ('DBA_USERS','V_$INSTANCE','USER_USERS','V_$VERSION','V_$SESSION') group by table_name order by 1;
connect / as sysdba
grant select_catalog_role to zcu;
connect zcu/Zcu_12345
select view_name from all_views where view_name in ('DBA_USERS','V_$INSTANCE','USER_USERS','V_$VERSION') order by 1;
connect / as sysdba
drop user zcu cascade;
