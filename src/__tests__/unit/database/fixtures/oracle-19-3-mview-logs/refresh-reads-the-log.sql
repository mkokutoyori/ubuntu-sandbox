set define off tab off lines 200 pages 100 long 4000 feedback on
create user zml identified by "Zml#2026x" quota unlimited on users;
grant create session, create table, create materialized view, create procedure to zml;
connect zml/"Zml#2026x"
set lines 160 pages 100 long 4000
create table t (id number primary key, a varchar2(10), b number);
create materialized view log on t;
create materialized view mv refresh fast on demand as select id, a, b from t where b > 0;
select index_name, column_name from user_ind_columns where table_name='MLOG$_T';
select index_name, uniqueness, index_type from user_indexes where table_name='MLOG$_T';
select comments from user_tab_comments where table_name='MLOG$_T';
select table_name, comments from user_tab_comments where table_name in ('MV','RUPD$_T');
select column_name, data_type, data_length, data_precision, data_scale, nullable from user_tab_columns where table_name='MLOG$_T' order by column_id;
select constraint_name from user_constraints where table_name='MLOG$_T';
select pct_free, ini_trans, logging from user_tables where table_name='MLOG$_T';
insert into t values (1,'x',5);
insert into t values (2,'y',6);
insert into t values (3,'n',-1);
commit;
delete from mlog$_t where id=2;
commit;
exec dbms_mview.refresh('MV','F')
select id from mv order by id;
select count(*) from mlog$_t;
update t set b=-5 where id=1;
update t set b=8 where id=3;
commit;
exec dbms_mview.refresh('MV','F')
select id, b from mv order by id;
exec dbms_mview.refresh('MV','C')
select id, b from mv order by id;
insert into t values (4,'q',9);
select count(*) from mlog$_t;
rollback;
select count(*) from mlog$_t;
insert into t values (4,'q',9);
exec dbms_mview.refresh('MV','F')
select id, b from mv order by id;
rollback;
select count(*) from t;
drop materialized view log on t;
insert into t values (5,'q',9);
commit;
exec dbms_mview.refresh('MV','F')
create materialized view log on t;
exec dbms_mview.refresh('MV','C')
insert into t values (6,'q',9);
commit;
exec dbms_mview.refresh('MV','F')
select id, b from mv order by id;
insert into t values (8,'q',9);
commit;
exec dbms_mview.refresh('MV')
select last_refresh_type, staleness, fast_refreshable, refresh_method from user_mviews;
alter table t add (z number);
alter table t drop column a;
delete from mlog$_t;
update mlog$_t set dmltype$$='D';
create table h (id number primary key, a number);
create materialized view log on h;
insert into h select level, level from dual connect by level <= 3;
commit;
select count(*) from mlog$_h;
select mview_name from user_mviews;
drop table h;
select object_name from user_objects where object_name like '%H';
create table MLOG$_G (x number);
create table g (id number primary key);
create materialized view log on g;
select log_table from user_mview_logs where master='G';
create table a_table_with_a_very_long_name_indeed (id number primary key);
create materialized view log on a_table_with_a_very_long_name_indeed;
select log_table from user_mview_logs where master like 'A_TAB%';
select object_name from user_objects where object_name like '%A_TABLE%' order by 1;
create table "Mixed" (id number primary key);
create materialized view log on "Mixed";
select log_table from user_mview_logs where master = 'Mixed';
connect / as sysdba
drop user zml cascade;
