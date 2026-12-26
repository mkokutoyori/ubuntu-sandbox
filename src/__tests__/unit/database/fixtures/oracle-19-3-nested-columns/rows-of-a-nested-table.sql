set lines 170 pages 100 tab off
col v format a30
col n format a30
col phones format a40
col table_name format a14
col parent_table_name format a14
col parent_table_column format a14
col type_name format a10
col column_name format a16
col data_type format a12
col object_name format a16
create user zcu identified by "Zcu_12345" default tablespace users quota unlimited on users;
grant create session, create table, create type, create procedure, create view to zcu;
connect zcu/Zcu_12345
create type va as varray(3) of varchar2(5);
/
create type nt as table of number(3);
/
create type phone as object (kind varchar2(5), num varchar2(10));
/
create type phones as table of phone;
/
create table c0 (id number, n nt);
create type ob as object (id number, tags nt);
/
create table c (id number primary key, v va, n nt) nested table n store as c_n;
insert into c values (1, va('a'), nt(1, 2));
insert into c values (2, null, null);
commit;
update table(select n from c where id = 2) set column_value = 1;
delete from table(select n from c where id = 2);
insert into table(select n from c where id = 9) values (1);
update table(select n from c where id = 9) set column_value = 1;
delete from table(select n from c where id = 9);
insert into table(select id from c where id = 1) values (1);
insert into table(select n from c where id = 1) values (1, 2);
insert into table(select n from c where id = 1) values (default);
insert into table(select n from c where id = 1) values (null);
insert into table(select n from c where id = 1) (column_value) values (7);
insert into table(select n from c where id = 1) (zz) values (7);
insert into table(select zz from c where id = 1) values (7);
insert into table(select n from zz where id = 1) values (7);
insert into table(select n, v from c where id = 1) values (7);
update table(select n from c where id = 1) set zz = 1;
update table(select n from c where id = 1) t set t.column_value = 5000 where t.column_value = 7;
update table(select n from c where id = 1) t set t.column_value = t.column_value + 1;
insert into the(select n from c where id = 1) values (77);
insert into table(select n from c where id = 1) select * from table(nt(8, 9));
select * from c order by id;
rollback;
select * from c order by id;
create trigger tr before update on c for each row begin raise_application_error(-20001, 'non'); end;
/
insert into table(select n from c where id = 1) values (3);
insert into c (id, n) values (3, nt(1, 1)) ;
update c set n = nt(9) where id = 1;
drop trigger tr;
update c set n = nt(9), v = va('x', 'y') where id = 1;
update c set n = va('x') where id = 1;
update c set n = 1 where id = 1;
insert into c values (4, nt(1), nt(1));
insert into c values (4, 'a', nt(1));
insert into c values (4, va('123456'), nt(1));
insert into c values (4, va('1', '2', '3', '4'), nt(1));
update c set v = null, n = null where id = 3;
select c.id, x.* from c, table(c.n) x where c.id = 1;
select id, (select count(*) from table(c.n)) k from c order by id;
select id, (select sum(column_value) from table(c.n)) k from c order by id;
select id from c where exists (select 1 from table(c.n) where column_value = 9);
desc c_n
insert into c_n values (1);
delete from c_n;
update c_n set column_value = 1;
lock table c_n in share mode;
alter table c_n add (z number);
alter table c_n modify (column_value not null);
insert into table(select n from c where id = 1) values (null);
create unique index c_nu on c_n (nested_table_id, column_value);
insert into table(select n from c where id = 1) values (9);
update c set n = nt(1, 1) where id = 1;
create index c_x on c_n (zz);
alter table c add (m nt);
alter table c add (m nt) nested table m store as c_m;
alter table c drop column m;
select table_name, parent_table_column from user_nested_tables order by 1;
alter table c rename column n to nn;
select table_name, parent_table_column from user_nested_tables order by 1;
alter table c_n rename to c_nr;
select table_name, parent_table_column from user_nested_tables order by 1;
alter table c rename to cc;
select table_name, parent_table_name from user_nested_tables order by 1;
select parent_table_name from user_varrays;
select segment_name, segment_type from user_segments where segment_name not like 'SYS%' order by 1;
create table k as select id, v from cc;
create table k2 as select id, nn from cc;
create table k2 nested table nn store as k2_n as select id, nn from cc;
select * from k order by id;
select * from k2 order by id;
drop table k purge;
drop table k2 purge;
create table o (id number, x ob) nested table x.tags store as o_t;
insert into o values (1, ob(5, nt(1, 2)));
select * from o;
select o.id, o.x.id, o.x.tags from o;
select t.id, y.column_value from o t, table(t.x.tags) y;
update o t set t.x.id = 6 where id = 1;
insert into table(select t.x.tags from o t where id = 1) values (3);
select t.x from o t;
select table_name, table_type_name, parent_table_name, parent_table_column from user_nested_tables where parent_table_name = 'O';
drop table o purge;
create table p (id number, n nt) nested table n store as p_n ((primary key (nested_table_id, column_value)) organization index compress);
insert into p values (1, nt(1, 2));
insert into p values (2, nt(1, 1));
create table q (id number, n nt) nested table n store as q_n nested table n store as q_n2;
create table q (id number, n nt) nested table n store as q;
create table q (id number) nested table id store as q_n;
create table q (id number, n nt) nested table n store as q_n tablespace users;
create global temporary table g (id number, n nt) nested table n store as g_n;
insert into g values (1, nt(1));
select * from g;
connect / as sysdba
select owner, table_name, parent_table_name from dba_nested_tables where owner = 'ZCU' order by 2;
select nested, count(*) from dba_tables where owner = 'ZCU' group by nested order by 1;
drop user zcu cascade;
