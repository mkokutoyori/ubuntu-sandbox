set define off tab off lines 200 pages 100 long 4000 feedback on
create user zml identified by "Zml#2026x" quota unlimited on users;
grant create session, create table, create materialized view, create job to zml;
connect zml/"Zml#2026x"
set lines 160 pages 100 long 4000
create table t (id number primary key, a varchar2(10), b number);
create materialized view log on t purge start with sysdate+1 next sysdate+2;
select purge_deferred, nvl2(purge_start,'y','n') s, purge_interval from user_mview_logs;
create materialized view mv refresh fast on demand as select id, a from t;
insert into t values (1,'a',1);
commit;
exec dbms_mview.refresh('MV','F')
select id, to_char(snaptime$$,'yyyy') y from mlog$_t;
exec dbms_mview.purge_log('T',1)
select count(*) from mlog$_t;
drop materialized view log on t;
create materialized view log on t purge next sysdate+2;
select purge_deferred, nvl2(purge_start,'y','n') s, purge_interval from user_mview_logs;
drop materialized view log on t;
create materialized view log on t purge immediate zorg;
create materialized view log on t purge next sysdate-1;
insert into t values (2,'a',1);
insert into t values (3,'a',1);
savepoint x;
insert into t values (4,'a',1);
rollback to x;
commit;
select count(*) from mlog$_t;
exec dbms_mview.refresh('MV','C')
exec dbms_mview.purge_log('ZML.T')
exec dbms_mview.purge_log('NOSUCH')
exec dbms_mview.refresh('MV','Z')
exec dbms_mview.refresh('MV,MV2','C')
create materialized view mv2 as select a, count(*) n from t group by a;
exec dbms_mview.refresh('MV,MV2','C')
exec dbms_mview.refresh('MV2','F')
exec dbms_mview.refresh('MV,MV2','FC')
exec dbms_mview.refresh(list=>'MV2',method=>'?')
select mview_name, last_refresh_type, staleness from user_mviews order by 1;
connect / as sysdba
drop user zml cascade;
