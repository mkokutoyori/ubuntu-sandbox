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
create synonym system.s1 for dba_users;
create synonym system.s2 for sys.dba_users;
create synonym system.s3 for v$instance;
create synonym system.s4 for sys.v_$instance;
create synonym system.s5 for user_tables;
select synonym_name, table_owner, table_name from dba_synonyms where owner = 'SYSTEM' and synonym_name like 'S_' order by 1;
select count(*) from system.s1 where username = 'SYS';
select count(*) from system.s2 where username = 'SYS';
select count(*) from system.s3;
select count(*) from system.s4;
select count(*) from system.s5 where 1 = 0;
drop synonym system.s1;
drop synonym system.s2;
drop synonym system.s3;
drop synonym system.s4;
drop synonym system.s5;
