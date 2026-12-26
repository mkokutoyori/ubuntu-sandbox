set lines 170 pages 100
col trigger_name for a10
col table_name for a8
col column_name for a10
col column_usage for a22
create user zerr identified by "Zerr#2026x" quota unlimited on users;
grant create session, create table, create view, create trigger, create procedure, create sequence to zerr;
connect zerr/"Zerr#2026x"
set serverout on
create table t (a number primary key, b number, c varchar2(10), d number, e number);
create table log (x number, y varchar2(20));
create sequence sq;
create procedure p1 (i in number, o out number, io in out number) is begin o := i; io := i; end;
/
create trigger tr1 before insert on t for each row begin select 1, 'x' into :new.b, :new.c from dual where :new.a > 0; end;
/
create trigger tr2 before insert on t for each row begin p1(:new.a, :new.d, :new.e); end;
/
create trigger tr3 after insert or update on t for each row begin insert into log values (:new.a, :old.c); end;
/
create trigger tr4 before update of d, e on t for each row begin if updating('D') then :new.e := 1; end if; :NEW."B" := 2; end;
/
create trigger tr5 after delete on t for each row begin insert into log values (:old.a, ':new.b'); /* :new.c */ -- :new.d
null; end;
/
create trigger tr6 before insert on t for each row begin :new.a := sq.nextval; p1(o => :new.d, i => 1, io => :new.e); end;
/
create trigger tr7 after insert on t for each row begin update log set x = :new.b where y = :new.c returning x into :new.d; end;
/
create trigger tr8 before insert on t for each row call p1(:new.a, :new.b, :new.e)
/
create trigger tr9 before insert or update of a on t for each row when (new.b = 1) declare z number := :new.b; begin for i in 1..:new.d loop z := z + :old.e; end loop; end;
/
select trigger_name, table_name, column_name, column_list, column_usage from user_trigger_cols order by 1, 3, 4;
alter table t drop column e;
select trigger_name, column_name, column_list, column_usage from user_trigger_cols where trigger_name in ('TR2','TR4','TR9') order by 1, 2, 3;
drop trigger tr1;
drop trigger tr2;
drop trigger tr3;
drop trigger tr4;
drop trigger tr5;
drop trigger tr6;
drop trigger tr7;
drop trigger tr8;
drop trigger tr9;
prompt == execute immediate without into
insert into t values (1, 2, 'x', 3);
commit;
begin execute immediate 'select 1/0 from dual'; dbms_output.put_line('ok ' || sql%rowcount); end;
/
begin execute immediate 'select sq.nextval from dual'; dbms_output.put_line('ok ' || sql%rowcount); end;
/
select sq.nextval from dual;
begin execute immediate 'select a from t for update'; dbms_output.put_line('ok ' || sql%rowcount); end;
/
select case when dbms_transaction.local_transaction_id is null then 'none' else 'open' end tx from dual;
rollback;
begin execute immediate 'select a from t where a = :1' using 1; dbms_output.put_line('ok ' || sql%rowcount); end;
/
begin execute immediate 'select a from t where a = :1'; end;
/
begin execute immediate 'select a from t where a = :1' using 1, 2; end;
/
begin execute immediate 'select count(*), a from t'; end;
/
begin execute immediate 'select to_number(''x'') from dual'; dbms_output.put_line('ok ' || sql%rowcount); end;
/
begin execute immediate 'select a from t where a = ''x'''; dbms_output.put_line('ok ' || sql%rowcount); end;
/
begin execute immediate 'select a from t order by to_number(c)'; dbms_output.put_line('ok ' || sql%rowcount); end;
/
begin execute immediate 'with q as (select 1/0 z from dual) select z from q'; dbms_output.put_line('ok ' || sql%rowcount); end;
/
connect / as sysdba
drop user zerr cascade;
exit
