set lines 100 pages 50
create type system.zob as object (a date, b number);
/
create table system.zt (x system.zob);
insert into system.zt values (system.zob(date '2020-01-02', 1.5));
select t.x.a, t.x.b from system.zt t;
select t.x.a + 1 from system.zt t;
select t.x.a - t.x.b from system.zt t;
select trunc(t.x.a), to_char(t.x.a, 'yyyy') y, greatest(t.x.a, date '2020-01-01') from system.zt t;
select min(t.x.a) from system.zt t;
desc system.zt
select column_name, data_type, data_type_owner from dba_tab_columns where owner = 'SYSTEM' and table_name = 'ZT';
drop table system.zt purge;
drop type system.zob;
