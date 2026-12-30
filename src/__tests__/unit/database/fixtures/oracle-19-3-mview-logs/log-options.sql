set define off tab off lines 200 pages 100 long 4000 feedback on
create user zml identified by "Zml#2026x" quota unlimited on users;
grant create session, create table, create materialized view, create procedure to zml;
connect zml/"Zml#2026x"
set lines 160 pages 100 long 4000
create table t (id number primary key, a varchar2(10), b number);
create materialized view log on t with zorglub;
create materialized view log on t zorglub;
create materialized view log on t with primary key (a) zorglub;
create materialized view log on t with primary;
create materialized view log on t with primary key, primary key;
create materialized view log on t with rowid, rowid;
create materialized view log on t with object id;
create materialized view log on t including values;
create materialized view log on t purge;
create materialized view log on t with ();
create materialized view log on t with (a);
select filter_columns, primary_key, rowids from user_mview_logs;
drop materialized view log on t;
create materialized view log on t including new values;
select include_new_values from user_mview_logs;
drop materialized view log on t;
create materialized view log on t excluding new values;
create materialized view log on t tablespace nosuch;
drop materialized view log on t;
create materialized view log on t tablespace nosuch;
create materialized view log on t tablespace users pctfree 20 nologging nocache noparallel with rowid, primary key (b, a), sequence purge immediate synchronous;
select column_name from user_tab_columns where table_name='MLOG$_T' order by column_id;
select tablespace_name, pct_free, logging from user_tables where table_name='MLOG$_T';
drop materialized view log on t;
create materialized view log on t with primary key, commit scn;
desc mlog$_t
select commit_scn_based from user_mview_logs;
insert into t values (1,'a',1);
select id, dmltype$$, old_new$$, change_vector$$, nvl2(xid$$,'xid','no') x from mlog$_t;
commit;
create materialized view mv refresh fast on demand as select id, a from t;
insert into t values (2,'a',1);
commit;
exec dbms_mview.refresh('MV','F')
select count(*) from mlog$_t;
select index_name, column_name from user_ind_columns where table_name='MLOG$_T';
drop materialized view log on t;
create materialized view log on t purge immediate asynchronous;
select purge_asynchronous, purge_deferred from user_mview_logs;
drop materialized view log on t;
create materialized view log on t purge start with sysdate next sysdate+1;
select purge_asynchronous, purge_deferred, purge_interval from user_mview_logs;
drop materialized view log on t;
create view v as select * from t;
create materialized view log on v;
create global temporary table gt (id number primary key);
create materialized view log on gt;
alter materialized view log on t add rowid;
create materialized view log on t;
alter materialized view log on t add rowid;
alter materialized view log on t add (a);
alter materialized view log on t add primary key;
alter materialized view log on t add sequence including new values;
select column_name from user_tab_columns where table_name='MLOG$_T' order by column_id;
select rowids, primary_key, filter_columns, sequence, include_new_values from user_mview_logs;
connect / as sysdba
drop user zml cascade;
