set lines 150 pages 200 tab off long 2000
create user zcu identified by "Zcu_12345" quota unlimited on users;
grant create session, create table, create procedure, create trigger, create sequence, create synonym, create type, create view, create materialized view, create cluster, create database link, select any dictionary to zcu;
connect zcu/Zcu_12345
create table t (id number);
create sequence ora$ptt_s;
create index ora$ptt_i on t (id);
create synonym ora$ptt_y for t;
create type ora$ptt_t as object (a number)
/
create or replace view ora$ptt_v as select id from t where id > 0;
create view ora$ptt_v2 as select count(*) n, 1 b from t a, dual;
create materialized view ora$ptt_m as select id from t;
create cluster ora$ptt_c (id number);
create database link ora$ptt_l using 'x';
create or replace trigger ora$ptt_g before insert on t begin null; end;
/
create or replace function ora$ptt_f return number is begin return 1; end;
/
create or replace package ora$ptt_k is end;
/
alter table t add constraint ora$ptt_u unique (id);
create table ora$ptt_zz as select * from t;
create global temporary table g (id number) on commit preserve rows;
insert into g values (1);
rollback;
drop table g;
create global temporary table g (id number) on commit preserve rows;
insert into g values (1);
delete from g;
commit;
drop table g;
truncate table g;
drop table g;
create global temporary table g (id number) on commit preserve rows;
select count(*) from g;
delete from g;
drop table g;
create global temporary table g (id number) on commit preserve rows;
insert into g values (1);
alter table g add (b number);
alter table g rename to g2;
rename g to g3;
alter table g modify (id number(4));
create index gi on g (id);
select temporary, duration, tablespace_name, status from user_indexes where table_name = 'G';
truncate table g;
create index gi on g (id);
insert into g values (1);
drop index gi;
alter index gi rebuild;
alter index gi rename to gj;
truncate table g;
drop table g;
create private temporary table ora$ptt_a (x blob);
create private temporary table ora$ptt_a (x long);
create private temporary table ora$ptt_a (x xmltype);
create private temporary table ora$ptt_a (x raw(5), y date, z timestamp, w interval day to second, v char(3), f float, i integer, bf binary_float, nv nvarchar2(5), ri rowid, tz timestamp with time zone);
desc ora$ptt_a
drop table ora$ptt_a;
create private temporary table ora$ptt_a (x) as select 1 from dual;
create private temporary table ora$ptt_a (x number) as select 1 from dual;
select * from ora$ptt_a;
create private temporary table ora$ptt_a (x number);
commit;
select * from ora$ptt_a;
create private temporary table ora$ptt_a as select to_clob('x') c from dual;
create private temporary table ora$ptt_a on commit preserve definition as select 1 a, 'x' b from dual union all select 2, 'y' from dual;
select * from ora$ptt_a;
rollback;
select * from ora$ptt_a;
create private temporary table ora$ptt_n (x number) nologging;
create private temporary table ora$ptt_n (x number) cache;
create private temporary table ora$ptt_n (x number) on commit preserve;
create private temporary table ora$ptt_n (x number) on commit;
create private temporary table ora$ptt_n (x number) on commit drop;
create private temporary table ora$ptt_n;
create private temporary table ora$ptt_n ();
insert into ora$ptt_a values (3, 'z');
commit;
create private temporary table ora$ptt_o (x number) on commit preserve definition;
insert into ora$ptt_o values (1);
insert into ora$ptt_o values (2);
savepoint a;
delete from ora$ptt_o;
rollback to a;
select count(*) from ora$ptt_o;
select object_name from user_objects where object_name like 'ORA$PTT%' order by 1;
insert into ora$ptt_o (x, zz) values (1, 2);
select zz from ora$ptt_o;
select * from zcu.ora$ptt_o;
insert into t select x from ora$ptt_o;
select count(*) from t;
connect / as sysdba
drop user zcu cascade;
