set lines 150 pages 100 serverout on
create user zerr identified by "Zerr#2026x" quota unlimited on users;
grant create session, create table, create view, create sequence, create synonym, create procedure, create trigger to zerr;
connect zerr/"Zerr#2026x"
create sequence s;
create table t (id number constraint tpk primary key, v varchar2(10));
insert into t values (1, 'a');
insert into t values (2, 'b');
prompt == sequence in from
select s.nextval from s;
select * from s;
select 1 from t, s;
insert into s values (1);
update s set a = 1;
delete from s;
select count(*) from zerr.s;
prompt == synonym with a link
create synonym sd for t@lnk;
create synonym se for zerr.t@lnk.world;
col synonym_name format a10
col table_owner format a10
col table_name format a10
col db_link format a12
select synonym_name, table_owner, table_name, db_link from user_synonyms order by 1;
select * from sd;
drop synonym sd;
prompt == named notation
create or replace function f1 (x number, y number default 10) return number is begin return x + y; end;
/
select f1(x => 2) from dual;
select f1(y => 1, x => 2) from dual;
select f1(3, y => 1) from dual;
select f1(z => 2) from dual;
select f1(y => 2) from dual;
select f1(x => 2, 3) from dual;
select id from t where f1(x => id, y => 0) = 2;
prompt == default named
create table f (b number constraint df default 3);
create table f (b number constraint dn null);
create table f (b number constraint df);
prompt == analytic
select nth_value(1,1) from dual;
select * from t where lag(1) > 0;
select lag(id) from t;
select row_number() from t;
select first_value(id) from t;
select id from t where row_number() over (order by id) = 1;
prompt == check option in line
insert into (select id from t where id < 3 with check option) values (50);
insert into (select id, v from t where id < 3 with check option) values (0, 'z');
update (select id from t where id < 3 with check option) set id = 9 where id = 2;
rollback;
connect / as sysdba
drop user zerr cascade;
exit
