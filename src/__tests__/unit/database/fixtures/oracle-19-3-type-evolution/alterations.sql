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
insert into tp values (1, p(1, 'a'), ps(p(2, 'b')));
commit;
alter type p add attribute (z date);
alter type p add attribute (z date) cascade;
alter type p add attribute z date cascade;
select * from tp;
desc p
desc tp
select column_name, data_type, internal_column_id i, segment_column_id s from user_tab_cols where table_name = 'TP' order by 3;
insert into tp values (2, p(1, 'a'), ps());
insert into tp values (2, p(1, 'a', sysdate), ps());
rollback;
alter type p modify attribute name varchar2(20) cascade;
alter type p modify attribute name varchar2(2) cascade;
alter type p modify attribute nosuch varchar2(2) cascade;
alter type p drop attribute z cascade;
alter type p drop attribute nosuch;
alter type p add attribute id number cascade;
alter type p add attribute (w number, y number) cascade including table data;
select * from tp;
select type_name, attributes from user_types order by 1;
select line, text from user_source where name = 'P' order by line;
select dbms_metadata.get_ddl('TYPE', 'P') from dual;
alter type ps modify element type p cascade;
create type vv as varray(3) of varchar2(5);
/
alter type vv modify limit 5 cascade;
alter type vv modify limit 2 cascade;
alter type vv modify element type varchar2(8) cascade;
alter type vv modify element type varchar2(3) cascade;
select type_name, upper_bound, length from user_coll_types order by 1;
alter type nosuch2 compile;
alter type p compile;
alter type p not final cascade;
select final, instantiable from user_types where type_name = 'P';
connect / as sysdba
drop user zcu cascade;
drop user zcv cascade;
