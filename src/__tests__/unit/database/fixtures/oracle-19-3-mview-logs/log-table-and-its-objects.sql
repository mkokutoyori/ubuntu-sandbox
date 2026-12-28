set define off tab off lines 200 pages 100 long 4000
create user zml identified by "Zml#2026x" quota unlimited on users;
grant create session, create table, create materialized view to zml;
connect zml/"Zml#2026x"
set lines 200 pages 100 long 4000
create table t (id number primary key, a varchar2(10), b number);
create materialized view log on t;
create table u (id number, a varchar2(10));
create materialized view log on u with rowid, sequence (a) including new values;
select object_name, object_type, status, generated, temporary from user_objects order by 1;
select table_name, temporary, duration, tablespace_name from user_tables order by 1;
desc mlog$_t
desc mlog$_u
desc rupd$_t
insert into t values (1,'x',5);
insert into t values (2,'y',6);
update t set a='z' where id=1;
update t set id=3 where id=2;
delete from t where id=1;
insert into u values (1,'x');
update u set a='y';
commit;
select id, to_char(snaptime$$,'yyyy') y, dmltype$$, old_new$$, change_vector$$ from mlog$_t;
select dmltype$$, old_new$$, change_vector$$, a from mlog$_u order by sequence$$;
select log_table, rowids, primary_key, object_id, filter_columns, sequence, include_new_values, purge_asynchronous, purge_deferred, commit_scn_based from user_mview_logs order by 1;
select index_name, table_name from user_indexes order by 1;
insert into mlog$_t(id) values (9);
delete from mlog$_t where id=9;
create index zi on mlog$_t(id);
drop table mlog$_t;
alter table mlog$_t add (zz number);
drop table rupd$_t;
truncate table mlog$_t;
select count(*) from mlog$_t;
create materialized view log on t;
create materialized view mv refresh fast on demand as select id, a, b from t;
insert into t values (7,'q',7);
commit;
select count(*) from mlog$_t;
exec dbms_mview.refresh('MV','F')
select count(*) from mlog$_t;
drop materialized view log on t;
select object_name, object_type from user_objects order by 1;
drop table u;
select object_name, object_type from user_objects order by 1;
connect / as sysdba
drop user zml cascade;
