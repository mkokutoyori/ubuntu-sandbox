set lines 150 pages 100 serverout on
create user zerr identified by "Zerr#2026x" quota unlimited on users;
grant create session, create table, create view, create sequence, create synonym, create procedure, create trigger to zerr;
connect zerr/"Zerr#2026x"
create table t (id number, v varchar2(10));
insert into t values (1, 'a');
insert into t values (2, 'b');
prompt == windows
select id from t having row_number() over (order by id) = 1;
select id from t group by row_number() over (order by id);
select id from t group by id having max(row_number() over (order by id)) = 1;
select max(row_number() over (order by id)) from t;
select id from t connect by row_number() over (order by id) < 2;
update t set v = 'x' where rank() over (order by id) = 1;
update t set v = row_number() over (order by id);
delete from t where row_number() over (order by id) = 1;
insert into t values (row_number() over (order by 1), 'z');
select id from t order by row_number() over (order by id desc);
select id from t where sum(id) over () = 3;
select id from t where rank() = 1;
select rank() from t;
select dense_rank() from t;
select cume_dist() from t;
select ntile(2) from t;
select nth_value(id, 2) from t;
select nth_value(id, 2) over (order by id) n from t;
select id from t where lead(id) over (order by id) is null;
select sum(lag(id) over (order by id)) over () from t;
prompt == inline check option
insert into (select id from t where id < 3 with check option) x values (7);
insert into (select id from t with read only) values (7);
delete from (select id from t where id < 3 with check option) where id = 1;
delete from (select id from t with read only);
update (select id from t with read only) set id = 5;
insert into (select id from t where id < 3 with check option) select 8 from dual;
select * from (select id from t with check option);
select * from (select id from t with read only) order by 1;
create view w as select id from t where id < 3 with check option;
insert into w values (50);
update w set id = 9;
insert into w select 50 from dual;
rollback;
prompt == packages by name
create or replace package pk as function f (a number, b number default 2) return number; end;
/
create or replace package body pk as function f (a number, b number default 2) return number is begin return a * b; end; end;
/
select pk.f(b => 5, a => 2) from dual;
select pk.f(b => 5, 2) from dual;
select pk.f(q => 5) from dual;
select dbms_random.value(low => 1, high => 1) v from dual;
select dbms_random.value(low => 1, 1) v from dual;
select substr('abc', 2, len => 1) from dual;
select to_char(sysdate, fmt => 'YYYY') from dual;
select sum(x => 1) from dual;
select upper(ch => 'a') from dual;
connect / as sysdba
drop user zerr cascade;
exit
