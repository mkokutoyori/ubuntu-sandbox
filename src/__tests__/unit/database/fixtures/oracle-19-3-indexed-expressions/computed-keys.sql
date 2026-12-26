set lines 170 pages 100
create table system.zvh (id number, t varchar2(20));
insert into system.zvh values (1, 'Ana');
insert into system.zvh values (2, 'ANA');
create unique index system.zh1 on system.zvh (upper(t));
delete from system.zvh where id = 2;
create unique index system.zh1 on system.zvh (upper(t));
insert into system.zvh values (3, 'ana');
insert into system.zvh values (4, null);
insert into system.zvh values (5, null);
insert into system.zvh values (6, 'Bob');
update system.zvh set t = 'aNa' where id = 6;
create unique index system.zh2 on system.zvh (case when id > 3 then 'k' end);
create unique index system.zh2 on system.zvh (case when id = 4 then 'k' end);
insert into system.zvh values (4, 'z');
select id, t from system.zvh order by 1;
create index system.zh3 on system.zvh (id / 0);
create index system.zh4 on system.zvh (to_number(t));
create index system.zh5 on system.zvh (id * 2);
insert into system.zvh values ('8', 'q');
create index system.zh6 on system.zvh (1 / (id - 8));
create index system.zh6 on system.zvh (1 / (id - 9));
insert into system.zvh values (9, 'r');
create index system.zh7 on system.zvh (dbms_random.value);
create index system.zh8 on system.zvh (user);
create index system.zh9 on system.zvh ((select 1 from dual));
create index system.zi0 on system.zvh (count(*));
create index system.zi1 on system.zvh (rownum);
create index system.zi2 on system.zvh (id + );
create index system.zi3 on system.zvh (upper(id2));
create index system.zi4 on system.zvh (id > 3);
create index system.zi5 on system.zvh ((id));
create index system.zi6 on system.zvh ("ID");
create index system.zi7 on system.zvh (id * 2);
create index system.zi7 on system.zvh (2 * id);
column column_expression format a100
column index_name format a5
column column_position format 9
column column_name format a14
select index_name, column_position, column_expression from dba_ind_expressions where table_name = 'ZVH' order by 1, 2;
select index_name, column_name, column_position from dba_ind_columns where table_name = 'ZVH' order by 1, 3;
select index_name, index_type, uniqueness, funcidx_status from dba_indexes where table_name = 'ZVH' order by 1;
drop table system.zvh purge;
