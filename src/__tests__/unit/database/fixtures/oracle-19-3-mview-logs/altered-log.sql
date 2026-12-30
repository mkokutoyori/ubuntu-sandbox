set define off tab off lines 200 pages 100 long 4000 feedback on
create user zml identified by "Zml#2026x" quota unlimited on users;
grant create session, create table, create materialized view, create job to zml;
connect zml/"Zml#2026x"
set lines 160 pages 100 long 4000
create table t (id number primary key, a varchar2(10), b number);
create materialized view log on t;
alter materialized view log on t;
alter materialized view log on t zorg;
alter materialized view log on t add zorg;
alter materialized view log on t add rowid, sequence (a, b) including new values;
alter materialized view log on t add rowid;
alter materialized view log on t add sequence;
alter materialized view log on t add (a);
alter materialized view log on t add (id);
alter materialized view log on t add (nosuch);
alter materialized view log on t excluding new values;
select include_new_values from user_mview_logs;
alter materialized view log on t pctfree 30;
select pct_free from user_tables where table_name='MLOG$_T';
alter materialized view log on t purge start with sysdate+1 next sysdate+2;
select purge_deferred, purge_interval from user_mview_logs;
alter materialized view log on t purge immediate;
select purge_deferred, purge_interval from user_mview_logs;
alter materialized view log force on t add rowid;
alter materialized view log on nosuch add rowid;
insert into t values (1,'a',1);
update t set b = 2;
delete from t;
select id, a, b, dmltype$$, old_new$$, change_vector$$ from mlog$_t;
drop materialized view log on t;
create materialized view log on t with sequence, rowid, primary key;
drop materialized view log on t;
create materialized view log on t with (a), rowid;
create materialized view log on t with rowid (a), sequence;
create materialized view log on t with rowid (a) sequence;
create materialized view log on t with sequence (a, b), rowid including new values;
select column_name from user_tab_columns where table_name='MLOG$_T' order by column_id;
drop materialized view log on t;
create materialized view log on t with rowid including new values pctfree 5;
create materialized view log on t pctfree 5 with rowid including new values;
create materialized view log on t with rowid including new values;
connect / as sysdba
drop user zml cascade;
