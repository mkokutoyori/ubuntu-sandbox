set feedback off linesize 25
column a format a15
column b format a15
break on a skip 1
compute count of b on a
set pagesize 9
select case when level < 3 then 'x' else 'y' end a, 'v'||level b, level n from dual connect by level <= 4;
set pagesize 10
select case when level < 3 then 'x' else 'y' end a, 'v'||level b, level n from dual connect by level <= 4;
set pagesize 11
select case when level < 3 then 'x' else 'y' end a, 'v'||level b, level n from dual connect by level <= 4;
set pagesize 12
select case when level < 3 then 'x' else 'y' end a, 'v'||level b, level n from dual connect by level <= 4;
set pagesize 13
select case when level < 3 then 'x' else 'y' end a, 'v'||level b, level n from dual connect by level <= 4;
break on a skip 2
set pagesize 8
select case when level < 3 then 'x' else 'y' end a, 'v'||level b, level n from dual connect by level <= 4;
set pagesize 9
select case when level < 3 then 'x' else 'y' end a, 'v'||level b, level n from dual connect by level <= 4;
exit
