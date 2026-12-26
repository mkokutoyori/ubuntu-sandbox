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
select table_name, column_name, data_type, data_length, data_precision, data_scale, nullable, column_id, char_length, char_used, character_set_name, num_distinct, avg_col_len, collation, char_col_decl_length, default_length, hidden_column, data_upgraded, histogram, user_generated, virtual_column, evaluation_edition from dba_tab_cols where owner='SYS' and table_name in ('DBA_CLUSTERS','V_$INSTANCE','V_$DATABASE','USER_OBJECTS') and (column_id < 6 or data_type not in ('VARCHAR2','NUMBER')) order by 1, 8;
select owner, table_name from dba_tab_columns where table_name in ('V$INSTANCE', 'V_$INSTANCE', 'DBA_USERS', 'GV$SESSION', 'GV_$SESSION') and column_id = 1 order by 1, 2;
select count(*) from dba_tab_columns where table_name = 'DBA_USERS';
select count(*) from all_tab_columns where table_name = 'V_$SESSION';
select count(*) from user_tab_columns where table_name = 'DBA_USERS';
select object_type, owner, object_name, status from dba_objects where object_name in ('DBA_USERS', 'V$INSTANCE', 'V_$INSTANCE', 'DBA_CLUSTERS') order by 2, 3, 1;
select owner, view_name, text_length from dba_views where view_name in ('V$INSTANCE', 'V_$INSTANCE');
select count(*) from all_tab_columns where table_name = 'DBA_USERS';
select count(*) from all_tab_columns where table_name = 'USER_TABLES';
