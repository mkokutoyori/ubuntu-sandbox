set lines 100 pages 100 tab off
create user zcu identified by "Zcu_12345" default tablespace users quota unlimited on users;
grant create session, create table, create type, create procedure to zcu;
create user zcv identified by "Zcv_12345";
grant create session to zcv;
connect zcu/Zcu_12345
create type p as object (id number, name varchar2(10));
/
create type ps as table of p;
/
create table tp (k number, x p, xs ps) nested table xs store as tp_x;
create index tpi on tp (x.name);
insert into tp values (1, p(1, 'a'), ps(p(2, 'b')));
commit;
create or replace function fp (a p) return number is begin return a.id; end;
/
select x from tp;
alter type p add attribute z number, drop attribute id cascade;
select status from user_objects where object_name = 'FP';
select x from tp;
select x from tp;
select k from tp;
select column_name, hidden_column, internal_column_id i from user_tab_cols where table_name = 'TP' order by 3;
select column_name from user_tab_cols where table_name = 'TP_X' order by internal_column_id;
alter type p drop attribute name cascade;
select index_name, status from user_indexes where table_name = 'TP' order by 1;
alter type p drop attribute z cascade;
alter type p add attribute n1 number invalidate;
select x from tp;
select k from tp;
alter type p add attribute n1 nosuch cascade;
alter type p add attribute n1 number;
alter type p add attribute n1 number not including table data;
alter type p add attribute n2 number cascade not including table data;
alter type p add attribute n3 number cascade convert to substitutable;
alter type p;
alter type p frob;
alter type p add;
alter type p add attribute;
alter type p add attribute (;
alter type p drop attribute (n1, n2) cascade;
alter type p modify attribute (n1 number(5)) cascade;
alter type p modify attribute n1 varchar2(5) cascade;
alter type p add member function f return number cascade;
select line, text from user_source where name = 'P' order by line;
alter type p replace as object (id number);
create type sing as object (a number);
/
alter type sing replace as object (a number, b number);
select type_name, attributes from user_types where type_name = 'SING';
alter type sing add attribute c number;
select line, text from user_source where name = 'SING' order by line;
alter type sing drop attribute (a, b, c);
connect zcv/Zcv_12345
alter type zcu.p add attribute q number cascade;
alter type zcu.nosuch add attribute q number cascade;
connect / as sysdba
drop user zcu cascade;
drop user zcv cascade;
