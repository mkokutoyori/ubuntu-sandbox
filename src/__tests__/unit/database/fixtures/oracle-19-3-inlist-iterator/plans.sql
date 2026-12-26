set lines 150 pages 100 tab off feedback off
create user zmv identified by "Zmv#2026x" quota unlimited on users;
grant create session, create table to zmv;
connect zmv/"Zmv#2026x"
set lines 150 pages 100 feedback off
create table zi1000 (id number constraint zipk1000 primary key, b number, c varchar2(20), d number);
insert into zi1000 select level, mod(level,100), 'x', mod(level,7) from dual connect by level <= 1000;
create index zib1000 on zi1000(b);
create index zibd1000 on zi1000(b,d);
commit;
exec dbms_stats.gather_table_stats(user,'ZI1000')
set autotrace traceonly explain
select * from zi1000 where id in (3);
select * from zi1000 where id in (3,4);
select * from zi1000 where id = 3 or id = 4;
select * from zi1000 where id in (3,4) and b = 3;
select id from zi1000 where id in (3,4,5,6);
select b from zi1000 where b in (3,4);
select b from zi1000 where b in (3,4) and d = 2;
select b from zi1000 where b in (3,4,5) and d = 2;
select * from zi1000 where b in (3,4);
select count(*) from zi1000 where b in (1,2,3);
select id from zi1000 where id in (3,4,5) order by id;
select * from zi1000 where b = 3 or id = 4;
delete from zi1000 where id in (3,4);
update zi1000 set c = 'y' where id in (3,4);
set autotrace off
create table zi10000 (id number constraint zipk10000 primary key, b number, c varchar2(20), d number);
insert into zi10000 select level, mod(level,100), 'x', mod(level,7) from dual connect by level <= 10000;
create index zib10000 on zi10000(b);
create index zibd10000 on zi10000(b,d);
commit;
exec dbms_stats.gather_table_stats(user,'ZI10000')
set autotrace traceonly explain
select * from zi10000 where id in (3);
select * from zi10000 where id in (3,4);
select * from zi10000 where id = 3 or id = 4;
select id from zi10000 where id in (3,4,5,6);
select b from zi10000 where b in (3,4);
select b from zi10000 where b in (3,4) and d = 2;
select b from zi10000 where b in (3,4);
select * from zi10000 where b in (3,4);
select count(*) from zi10000 where b in (1,2,3);
select id from zi10000 where id in (3,4,5) order by id;
delete from zi10000 where id in (3,4);
update zi10000 set c = 'y' where id in (3,4);
set autotrace off
select id, c from zi1000 where id in (6,5,3000) order by id desc;
connect / as sysdba
drop user zmv cascade;
