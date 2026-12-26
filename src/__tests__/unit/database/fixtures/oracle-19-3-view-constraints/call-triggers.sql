set lines 170 pages 100
create user zerr identified by "Zerr#2026x" quota unlimited on users;
grant create session, create table, create trigger, create procedure to zerr;
connect zerr/"Zerr#2026x"
create table t (a number, b number);
create table log (x number, y number);
create procedure p1 (i in number, o in out number) is begin o := nvl(o, 0) + i * 10; end;
/
create procedure p2 is begin insert into log values (0, 0); end;
/
create or replace trigger tr1 before insert on t for each row call p1(:new.a, :new.b)
/
insert into t values (1, 5);
select * from t;
select trigger_type, action_type, trigger_body from user_triggers;
select text from user_source where name = 'TR1';
create or replace trigger tr2 after insert on t call p2
/
insert into t values (2, 5);
select * from log;
create or replace trigger tr3 after insert on t call nope(1)
/
show errors
drop trigger tr3;
create or replace trigger tr4 after insert on t call p2();
/
show errors
select trigger_name, action_type, status from user_triggers order by 1;
connect / as sysdba
drop user zerr cascade;
exit
