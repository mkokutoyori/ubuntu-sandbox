set lines 200 pages 200 tab off
column owner format a6
column table_name format a12
column tablespace_name format a6
column duration format a12
create user zcu identified by "Zcu_12345" quota unlimited on users;
grant create session, create table, select any dictionary to zcu;
connect zcu/Zcu_12345
create table t (a number);
create private temporary table ora$ptt_a (a number);
select sid - sys_context('userenv','sid') sid, inst_id, owner, table_name, tablespace_name, duration, num_rows, blocks, avg_row_len, last_analyzed, txn_id, save_point_num from user_private_temp_tables;
select count(*) from v$transaction;
insert into t values (1);
savepoint x;
create private temporary table ora$ptt_b (a number);
create private temporary table ora$ptt_c (a number) on commit preserve definition;
select table_name, duration, length(txn_id) txn_id from user_private_temp_tables order by 1;
rollback to x;
select table_name from user_private_temp_tables order by 1;
commit;
create private temporary table ora$ptt_d (a number);
create index i1 on t (a);
select table_name from user_private_temp_tables order by 1;
create private temporary table ora$ptt_d (a number);
insert into ora$ptt_d values (1);
savepoint y;
drop table ora$ptt_d;
rollback to y;
select count(*) from ora$ptt_d;
create private temporary table ora$ptt_d (a number);
insert into ora$ptt_d values (2);
rollback to y;
select count(*) from ora$ptt_d;
insert into ora$ptt_d values (3);
rollback;
select count(*) from ora$ptt_d;
grant dba to zcu;
create private temporary table ora$ptt_e (a number) tablespace nope;
connect / as sysdba
create private temporary table ora$ptt_e (a number);
drop user zcu cascade;
