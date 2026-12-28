set define off tab off lines 200 pages 100 long 4000 feedback on
create user zml identified by "Zml#2026x" quota unlimited on users;
grant create session, create table, create materialized view, create job to zml;
connect zml/"Zml#2026x"
set lines 160 pages 100 long 4000
alter session set nls_date_format='yyyy-mm-dd';
create table t (id number primary key, a varchar2(10), b number);
create materialized view log on t;
create materialized view mv refresh fast on demand as select id, a from t;
create materialized view mf as select id, a from t;
create materialized view mc refresh complete as select id, a from t;
insert into t values (1,'a',1);
commit;
select nvl2(last_purge_date,'y','n') d, last_purge_status, num_rows_purged from user_mview_logs;
exec dbms_mview.refresh('MV','F')
select count(*) from mlog$_t;
exec dbms_mview.refresh('MF')
select count(*) from mlog$_t;
select nvl2(last_purge_date,'y','n') d, last_purge_status, num_rows_purged from user_mview_logs;
select mview_name, last_refresh_type, fast_refreshable, refresh_method, staleness from user_mviews order by 1;
create materialized view md build deferred refresh fast as select id, a from t;
insert into t values (2,'a',1);
commit;
exec dbms_mview.refresh('MV','F')
exec dbms_mview.refresh('MF','F')
select count(*) from mlog$_t;
exec dbms_mview.refresh('MD','F')
exec dbms_mview.refresh('MD')
select count(*) from md;
drop materialized view mf;
insert into t values (3,'a',1);
commit;
exec dbms_mview.refresh('MV','F')
exec dbms_mview.refresh('MD','F')
select count(*) from mlog$_t;
truncate table t;
select count(*) from mlog$_t;
exec dbms_mview.refresh('MV','?')
select count(*) from mv;
select mview_name, last_refresh_type from user_mviews order by 1;
grant select on t to system;
select grantee, table_name from user_tab_privs where table_name like '%T';
create index zi on mlog$_t(id);
drop table t;
select object_name from user_objects order by 1;
select mview_name, staleness, compile_state from user_mviews order by 1;
exec dbms_mview.refresh('MV','C')
drop table mv;
connect / as sysdba
drop user zml cascade;
