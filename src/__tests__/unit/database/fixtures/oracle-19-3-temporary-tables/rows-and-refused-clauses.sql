set lines 150 pages 200 tab off
column table_name format a22
create user zcu identified by "Zcu_12345" quota unlimited on users;
grant create session, create table, create procedure, create sequence, select any dictionary to zcu;
connect zcu/Zcu_12345
create global temporary table g (id number constraint g_pk primary key, n varchar2(5)) on commit preserve rows;
create global temporary table h (id number) on commit delete rows;
insert into g values (1, 'a');
insert into h values (1);
select count(*) from g;
select count(*) from h;
commit;
select count(*) from g;
select count(*) from h;
declare
  n number;
begin
  execute immediate 'insert into g values (2, ''b'')';
  select count(*) into n from g;
  dbms_output.put_line(n);
end;
/
rollback;
select count(*) from g;
connect zcu/Zcu_12345
select count(*) from g;
insert into g values (1, 'z');
insert into g values (1, 'z');
truncate table g;
select count(*) from g;
insert into g values (1, 'z');
truncate table g;
select count(*) from g;
drop table g;
insert into h values (5);
drop table h;
create global temporary table k (id number) on commit preserve rows;
insert into k values (1);
drop table k;
commit;
drop table k;
truncate table k;
drop table k;
create private temporary table ora$ptt_a (id number, n varchar2(5)) on commit preserve definition;
insert into ora$ptt_a values (1, 'a');
savepoint s;
insert into ora$ptt_a values (2, 'b');
rollback to s;
select * from ora$ptt_a;
update ora$ptt_a set n = 'zz';
delete from ora$ptt_a where id = 3;
merge into ora$ptt_a t using (select 9 id from dual) s on (t.id = s.id) when not matched then insert values (s.id, 'm');
select * from ora$ptt_a order by id;
create table t (id number);
select * from ora$ptt_a order by id;
insert into ora$ptt_a values ('x', 'a');
begin
  execute immediate 'create private temporary table ora$ptt_p (x number) on commit preserve definition';
  execute immediate 'insert into ora$ptt_p values (7)';
end;
/
select * from ora$ptt_p;
begin insert into ora$ptt_p values (8); end;
/
select object_type, count(*) from user_objects group by object_type order by 1;
select count(*) from user_tab_columns where table_name like 'ORA$PTT%';
select table_name, num_rows, blocks, avg_row_len from user_private_temp_tables order by 1;
flashback table ora$ptt_p to before drop;
drop table ora$ptt_p purge;
drop table ora$ptt_a;
select count(*) from user_recyclebin where original_name like 'ORA%';
create private temporary table "ora$ptt_q" (x number);
create private temporary table ora$ptt_ (x number);
create private temporary table ora$ptt_r (x number, x number);
create private temporary table ora$ptt_s (x zorglub);
create private temporary table ora$ptt_t (x number generated always as identity);
create private temporary table ora$ptt_u (x number, y number as (x*2));
create private temporary table ora$ptt_v (x number, constraint c primary key (x));
create private temporary table ora$ptt_w (x number) on commit drop definition on commit drop definition;
create private temporary table ora$ptt_x (x number) partition by hash (x) partitions 2;
create private temporary table ora$ptt_y (x number) organization index;
create private temporary table ora$ptt_z (x clob, y varchar2(20 char)) on commit preserve definition;
create private table ora$ptt_z (x number);
create private temporary ora$ptt_z (x number);
create private temporary table (x number);
create private temporary table zcv.ora$ptt_z (x number);
exec dbms_stats.gather_table_stats(user, 'ORA$PTT_Z')
connect / as sysdba
select count(*) from dba_private_temp_tables;
alter session set private_temp_table_prefix = 'ORA$XX_';
alter system set private_temp_table_prefix = 'ORA$XX_';
alter system set private_temp_table_prefix = 'ORA$XX_' deferred;
alter system set private_temp_table_prefix = 'ORA$PTT_' deferred;
drop user zcu cascade;
