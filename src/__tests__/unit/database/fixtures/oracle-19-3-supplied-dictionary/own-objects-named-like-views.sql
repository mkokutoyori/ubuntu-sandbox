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
create user zcu identified by "Zcu_12345" default tablespace users quota unlimited on users;
grant create session, create table, create synonym, create view to zcu;
connect zcu/Zcu_12345
create table t (a number);
create table cat (mine number);
create synonym syn for t;
create view tabs as select a mine2 from t;
create table seq (mine3 number);
create table dict (mine4 number);
desc cat
desc syn
desc zcu.syn
desc tabs
desc seq
desc zcu.seq
desc dict
desc sys.syn
desc public.syn
select * from cat;
select * from syn;
select * from tabs;
select count(*) from sys.tab where 1 = 0;
select count(*) from zcu.obj;
insert into cat values (1);
select * from cat;
connect / as sysdba
drop user zcu cascade;
