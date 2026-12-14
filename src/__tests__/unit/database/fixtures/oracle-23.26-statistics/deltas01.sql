set tab off
set feedback off
set verify off
set pagesize 100
create table st69 (a number, b varchar2(10));
insert into st69 select level, 'v' || mod(level, 3) from dual connect by level <= 20;
commit;
column v0 new_value v0 noprint
column v1 new_value v1 noprint
select count(*) from st69;
select count(*) from st69;
select value v0 from v$mystat where statistic# = 893;
select value v1 from v$mystat where statistic# = 893;
select value v0 from v$mystat where statistic# = 893;
select count(*) from st69;
select value v1 from v$mystat where statistic# = 893;
select &v1 - &v0 "table scans (short tables)" from dual;
select value v0 from v$mystat where statistic# = 899;
select count(*) from st69;
select value v1 from v$mystat where statistic# = 899;
select &v1 - &v0 "table scan rows gotten" from dual;
select value v0 from v$mystat where statistic# = 1453;
select a from st69 where a <= 3 order by a desc;
select value v1 from v$mystat where statistic# = 1453;
select &v1 - &v0 "sorts (memory)" from dual;
select value v0 from v$mystat where statistic# = 1455;
select a from st69 where a <= 3 order by a desc;
select value v1 from v$mystat where statistic# = 1455;
select &v1 - &v0 "sorts (rows)" from dual;
select value v0 from v$mystat where statistic# = 1453;
select b, count(*) from st69 group by b;
select value v1 from v$mystat where statistic# = 1453;
select &v1 - &v0 "hash group by sorts" from dual;
select value v0 from v$mystat where statistic# = 6;
insert into st69 values (21, 'x');
commit;
select value v1 from v$mystat where statistic# = 6;
select &v1 - &v0 "user commits" from dual;
select value v0 from v$mystat where statistic# = 7;
insert into st69 values (22, 'y');
rollback;
select value v1 from v$mystat where statistic# = 7;
select &v1 - &v0 "user rollbacks" from dual;
select value v0 from v$mystat where statistic# = 348;
insert into st69 values (23, 'z');
select value v1 from v$mystat where statistic# = 348;
select case when &v1 > &v0 then 'grew' else 'flat' end "redo size" from dual;
rollback;
select value v0 from v$mystat where statistic# = 348;
select count(*) from st69;
select value v1 from v$mystat where statistic# = 348;
select case when &v1 > &v0 then 'grew' else 'flat' end "redo size of a query" from dual;
alter system flush buffer_cache;
select value v0 from v$mystat where statistic# = 244;
select count(*) from st69;
select value v1 from v$mystat where statistic# = 244;
select case when &v1 > &v0 then 'read' else 'cached' end "physical reads after flush" from dual;
select value v0 from v$mystat where statistic# = 244;
select count(*) from st69;
select value v1 from v$mystat where statistic# = 244;
select case when &v1 > &v0 then 'read' else 'cached' end "physical reads once cached" from dual;
select (select value from v$sysstat where name = 'logons current') - (select count(*) from v$session) "logons current - sessions" from dual;
select count(*) "mystat rows not in sesstat" from v$mystat m where not exists (select 1 from v$sesstat s where s.sid = m.sid and s.statistic# = m.statistic#);
select count(distinct sid) "mystat sids" from v$mystat;
select case when (select value from v$sysstat where statistic# = 6) >= (select value from v$mystat where statistic# = 6) then 'yes' else 'no' end "system commits cover mine" from dual;
drop table st69 purge;
exit
