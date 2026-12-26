set lines 150 pages 200 tab off
create user zcu identified by "Zcu_12345" quota unlimited on users;
grant create session, create table, create procedure, create trigger, select any dictionary to zcu;
grant execute on dbms_stats to zcu;
connect zcu/Zcu_12345
create global temporary table g (id number primary key, n varchar2(5)) on commit preserve rows;
create global temporary table h (id number) on commit delete rows;
create table t (id number);
insert into g values (1, 'a');
insert into h values (1);
host printf "select count(*) g from g;\nselect count(*) h from h;\ninsert into g values (1, 'z');\ninsert into g values (2, 'z');\nselect count(*) g from g;\ndrop table g;\ntruncate table g;\ndrop table g;\ndrop table h;\n" | sqlplus -s zcu/Zcu_12345
select id, n from g;
host printf "alter table g add (z number);\ncreate index gi on g (n);\ndrop table h;\ntruncate table h;\n" | sqlplus -s zcu/Zcu_12345
commit;
host printf "alter table h add (z number);\ncreate index hi on h (z);\ncreate index gi on g (n);\n" | sqlplus -s zcu/Zcu_12345
select num_rows, blocks from user_tables where table_name = 'G';
select segment_name from user_segments order by 1;
select table_name, temporary, duration, tablespace_name from user_tables order by 1;
truncate table g;
insert into t values (1);
create private temporary table ora$ptt_a (id number);
insert into ora$ptt_a values (1);
rollback;
select count(*) from t;
select count(*) from ora$ptt_a;
create private temporary table ora$ptt_b (id number) on commit preserve definition;
insert into t values (2);
insert into ora$ptt_b values (2);
drop table ora$ptt_b;
rollback;
select count(*) from t;
create private temporary table ora$ptt_b (id number) on commit preserve definition;
insert into t values (3);
insert into ora$ptt_b values (2);
truncate table ora$ptt_b;
rollback;
select count(*) from t;
host printf "select count(*) from ora\$ptt_b;\nselect table_name from dba_private_temp_tables;\ncreate private temporary table ora\$ptt_b (y varchar2(3)) on commit preserve definition;\ninsert into ora\$ptt_b values ('ok');\nselect * from ora\$ptt_b;\nselect table_name, sid - sys_context('userenv','sid') d from dba_private_temp_tables where sid = sys_context('userenv','sid');\n" | sqlplus -s zcu/Zcu_12345
select count(*) from ora$ptt_b;
begin
  insert into g values (4, 'x');
  for r in (select id from g) loop dbms_output.put_line(r.id); end loop;
  insert into ora$ptt_b select id from g;
  commit;
end;
/
select * from ora$ptt_b;
create or replace trigger trg before insert on ora$ptt_b for each row begin null; end;
/
lock table ora$ptt_b in exclusive mode;
analyze table ora$ptt_b compute statistics;
select rowid is_null from ora$ptt_b where rowid is null;
create table t9 as select * from ora$ptt_b;
revoke select on ora$ptt_b from system;
audit select on ora$ptt_b;
create materialized view mv as select * from ora$ptt_b;
alter table ora$ptt_b add constraint u unique (id);
rename t to ora$ptt_z;
alter table t rename to ora$ptt_z;
create sequence ora$ptt_s;
create index ora$ptt_i on t (id);
create or replace procedure ora$ptt_p is begin null; end;
/
create synonym ora$ptt_y for t;
create type ora$ptt_t as object (a number)
/
purge table ora$ptt_b;
select dbms_metadata.get_ddl('TABLE', 'ORA$PTT_B') from dual;
connect / as sysdba
drop user zcu cascade;
