set lines 170 pages 100 tab off
create user zcu identified by "Zcu_12345" default tablespace users quota unlimited on users;
grant create session, create table, create type, create view, create procedure to zcu;
connect zcu/Zcu_12345
create type nt as table of number(3);
/
create type phone as object (kind varchar2(5), num varchar2(10));
/
create type phones as table of phone;
/
col table_name format a32
col parent_table_name format a32
col parent_table_column format a10
col o format a32
col original_name format a32
col column_name format a16
create table c (id number primary key, n nt, p phones) nested table n store as c_n nested table p store as c_p;
create index c_ni on c_n (column_value);
insert into c values (1, nt(1, 2), phones(phone('a', '1')));
insert into c values (2, nt(), null);
commit;
create view w as select id, n, p from c;
select w.id, t.column_value from w, table(w.n) t order by 1, 2;
insert into table(select n from w where id = 1) values (3);
insert into table(select n from (select id, n from c) where id = 1) values (4);
select column_value from table(select n from c where id = 1);
begin
  insert into table(select n from c where id = 1) values (5);
  dbms_output.put_line(sql%rowcount);
  update table(select n from c where id = 1) set column_value = column_value + 1;
  for r in (select column_value v from table(select n from c where id = 1) order by 1) loop
    dbms_output.put_line(r.v);
  end loop;
  delete from table(select n from c where id = 1);
end;
/
set serveroutput on
declare
  x nt;
  y phones := phones(phone('z', '26'));
  k number := 1;
begin
  select n into x from c where id = 1;
  dbms_output.put_line(x.count);
  x.extend(2); x(1) := 11; x(2) := 12;
  update c set n = x, p = y where id = k;
  insert into table(select n from c where id = k) values (k) returning column_value into k;
  dbms_output.put_line(k);
  insert into c values (3, x, y);
  select p into y from c where id = 3;
  dbms_output.put_line(y(1).num);
end;
/
select * from c order by id;
rollback;
merge into c using (select 1 id from dual) s on (c.id = s.id) when matched then update set n = nt(8);
select n from c where id = 1;
rollback;
delete from c where id = 1;
rollback;
select id, cardinality(n) k from c order by id;
drop table c;
select table_name, parent_table_name, parent_table_column from user_nested_tables;
select original_name, type, can_undrop, can_purge from user_recyclebin order by 2, 1;
select table_name, dropped from user_tables;
flashback table c to before drop;
select regexp_replace(table_name, 'BIN\$.*', 'BIN') table_name, parent_table_name, parent_table_column from user_nested_tables order by 3;
select regexp_replace(index_name, '(BIN|SYS_).*', '\1') o, table_name from user_indexes order by 1, 2;
select * from c order by id;
insert into table(select n from c where id = 1) values (3);
rollback;
drop table c purge;
select count(*) from user_recyclebin;
select count(*) from user_objects where object_type in ('TABLE', 'INDEX');
create table c (id number, n nt default nt(7)) nested table n store as c_n;
insert into c (id) values (1);
insert into c values (2, default);
select * from c;
alter table c modify (n nt not null);
alter table c add constraint ck check (cardinality(n) < 3);
insert into c values (3, nt(1, 2, 3));
alter table c add constraint cu unique (n);
truncate table c;
select count(*) from c;
drop type nt;
select dbms_metadata.get_ddl('TABLE', 'C') from dual;
connect / as sysdba
drop user zcu cascade;
