set lines 170 pages 100 serverout on
col trigger_name for a10
col table_name for a8
col column_name for a10
col column_usage for a20
col constraint_name for a10
col view_related for a16
col r_constraint_name for a10
create user zerr identified by "Zerr#2026x" quota unlimited on users;
grant create session, create table, create view, create trigger, create procedure to zerr;
connect zerr/"Zerr#2026x"
create table t (a number primary key, b number, c varchar2(10));
create table u (a number);
create trigger tr1 before insert or update of b, c on t for each row begin :new.b := :old.b + 1; end;
/
create trigger tr2 before insert on t for each row begin :new.b := nvl(:new.b, 0); if :old.a is null then :new.c := 'x'; end if; end;
/
create trigger tr3 after update on t begin null; end;
/
create trigger tr4 before update on t referencing new as n old as o for each row when (n.b > o.b) begin if :n.a = 1 then :n.c := :o.c; end if; end;
/
create trigger tr5 before update of a on t begin null; end;
/
create trigger tr6 before insert on t for each row begin zz := :new.a; end;
/
prompt == trigger cols
select trigger_name, table_name, column_name, column_list, column_usage from user_trigger_cols order by 1, 3, 4;
prompt == view constraints
create view v as select a, b, c from t;
create view v2 as select a, b from t;
alter view v add constraint vpk primary key (a) disable novalidate;
alter view v add constraint vuk unique (b) disable novalidate;
alter view v2 add constraint vfk foreign key (a) references v (a) disable novalidate;
alter view v add constraint vpk2 primary key (b) disable novalidate;
alter view v add constraint vz unique (zz) disable novalidate;
alter view v add constraint vk unique (c);
alter view v add constraint vk unique (c) disable;
alter view v add constraint vk unique (c) enable novalidate;
alter view v add constraint vk check (a > 1) disable novalidate;
alter view v modify constraint vpk rely;
alter view v modify constraint vpk enable;
select constraint_name, constraint_type, table_name, status, validated, rely, view_related, r_constraint_name, index_name from user_constraints where table_name in ('V', 'V2') order by 1;
select constraint_name, table_name, column_name, position from user_cons_columns where table_name in ('V', 'V2') order by 1;
alter view v drop constraint vuk;
alter view v drop constraint vuk;
alter view v drop constraint vpk;
alter view v drop constraint vpk cascade;
alter view v drop primary key;
alter view v drop unique (b);
alter table v add constraint q primary key (a) disable novalidate;
alter view v2 add primary key (a) disable novalidate;
select constraint_type, view_related from user_constraints where table_name in ('V', 'V2') order by 1;
create or replace view v2 as select a, b from t;
select constraint_type, view_related from user_constraints where table_name in ('V', 'V2') order by 1;
create view v3 (x unique rely disable novalidate, y, constraint v3pk primary key (y) rely disable novalidate) as select a, b from t;
select constraint_name, constraint_type, rely, view_related from user_constraints where table_name = 'V3' and constraint_name not like 'SYS%';
drop view v3;
alter view nope add constraint a1 primary key (a) disable novalidate;
alter view t add constraint a1 primary key (a) disable novalidate;
alter view v zorglub;
alter view v;
prompt == execute immediate without into
begin execute immediate 'select 1/0 from dual'; dbms_output.put_line('ok ' || sql%rowcount); end;
/
begin execute immediate 'select zz from dual'; end;
/
begin execute immediate 'select a from nope'; end;
/
begin execute immediate 'select a from t for update'; dbms_output.put_line('ok ' || sql%rowcount); end;
/
begin execute immediate 'select u.nope from dual u'; end;
/
connect / as sysdba
drop user zerr cascade;
exit
