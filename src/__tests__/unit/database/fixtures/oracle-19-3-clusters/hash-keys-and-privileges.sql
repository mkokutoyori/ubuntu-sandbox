set lines 170 pages 100
col single_table format a12
col dg format a14
col ins format a14
col ca format a9
col st format a9
create cluster system.zca (a number, a number);
create cluster system.zca (a clob);
create cluster system.zca ();
create cluster system.zca;
create cluster system.zca (a number) size 1K index;
create cluster system.zcb (a number) hashkeys 50 hash is a size 200;
create cluster system.zcb (a number(5)) hashkeys 50 hash is a size 200;
create cluster system.zcc (a number(5)) single table hashkeys 1000 size 100 tablespace users;
create cluster system.zcd (a number(5)) hashkeys 0;
create cluster system.zcd (a number(5)) hashkeys abc;
create cluster system.zcd (a number(5)) pctfree 5 pctused 60 initrans 3 tablespace users;
create cluster system.zce (a number(5) sort) hashkeys 5;
create cluster system.zcf (a number(5), b number sort) hashkeys 5;
create cluster system.zcg (a number) size 999999;
create cluster system.zcg (a number) tablespace nada;
create table system.zca (x number);
create cluster nada.zcx (a number);
column cluster_name format a8
select cluster_name, tablespace_name, pct_free, pct_used, key_size, ini_trans, cluster_type, function, hashkeys, single_table from dba_clusters where owner = 'SYSTEM' and cluster_name like 'ZC%' order by 1;
select cluster_name, hash_expression from dba_cluster_hash_expressions where owner = 'SYSTEM';
create table system.zs1 (a number(5), v number) cluster system.zcc (a);
create table system.zs2 (a number(5), v number) cluster system.zcc (a);
insert into system.zs1 values (1, 5);
rollback;
select dbms_metadata.get_ddl('CLUSTER', 'ZCC', 'SYSTEM') from dual;
rename zca to zcz;
comment on table system.zca is 'x';
select * from system.zca;
desc system.zca
drop table system.zca;
drop index system.zca;
drop cluster system.zca;
drop cluster system.zcb;
drop cluster system.zcc including tables;
drop cluster system.zcd;
drop cluster system.zcf;
drop cluster system.zce;
drop cluster system.zcg;
drop cluster;
create cluster;
create cluster system.;
truncate cluster system.zzz;
alter cluster system.zzz size 5;
create index system.zi on cluster system.zzz;
create user zcu identified by zcu quota unlimited on users;
grant create session, create table to zcu;
connect zcu/zcu
create cluster zcx (a number);
connect / as sysdba
grant create cluster to zcu;
connect zcu/zcu
create cluster zcx (a number);
select cluster_name from user_clusters;
create cluster system.zcx (a number);
drop cluster system.zzz;
connect / as sysdba
create cluster system.zcy (a number);
connect zcu/zcu
drop cluster system.zcy;
create table zct (a number) cluster system.zcy (a);
create index zci on cluster system.zcy;
alter cluster system.zcy size 100;
truncate cluster system.zcy;
connect / as sysdba
drop cluster system.zcy;
drop user zcu;
drop user zcu cascade;
