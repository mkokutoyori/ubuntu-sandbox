set define off tab off lines 200 pages 100 long 4000 feedback on
create user zml identified by "Zml#2026x" quota unlimited on users;
grant create session, create table, create materialized view, create job to zml;
connect zml/"Zml#2026x"
set lines 160 pages 100 long 4000
create table t (id number primary key, a varchar2(10), b number);
create table c (id number primary key, tid number);
create materialized view log on t;
create materialized view m1 refresh fast on demand as select a, count(*) n from t group by a;
create materialized view m2 refresh fast on demand as select a, b from t;
create materialized view m3 refresh fast on demand as select t.rowid r1, c.rowid r2, t.id, c.id cid from t, c where c.tid = t.id;
create materialized view m4 refresh fast on demand with rowid as select a, b from t;
create materialized view m6 refresh fast on demand as select id, sysdate d from t;
create materialized view m7 refresh fast on demand as select distinct id from t;
drop materialized view log on t;
create materialized view log on t with rowid;
create materialized view m1 refresh fast on demand as select a, count(*) n from t group by a;
create materialized view m2 refresh fast on demand as select id, a from t;
create materialized view m4 refresh fast on demand with rowid as select a, b from t;
insert into t values (1,'a',1);
commit;
exec dbms_mview.refresh('M4','F')
select * from m4;
drop materialized view log on t;
create materialized view log on t with rowid (a) including new values;
create materialized view m1 refresh fast on demand as select a, count(*) n from t group by a;
create materialized view m8 refresh fast on demand as select a, sum(b) s, count(*) n from t group by a;
create materialized view log on c with rowid;
create materialized view m3 refresh fast on demand as select t.rowid r1, c.rowid r2, t.id, c.id cid from t, c where c.tid = t.id;
create materialized view m9 refresh fast on demand as select t.id, c.id cid from t, c where c.tid = t.id;
insert into t values (2,'a',1);
insert into c values (7,2);
commit;
exec dbms_mview.refresh('M1','F')
exec dbms_mview.refresh('M3','F')
select a, n from m1;
select id, cid from m3;
select count(*) from mlog$_t;
connect / as sysdba
drop user zml cascade;
