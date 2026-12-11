set pagesize 50 linesize 25 feedback off
column a format a15
column b format a15
break on a skip 1
compute count of b on a
select case when level < 3 then 'x' else 'y' end a, 'v'||level b, level n from dual connect by level <= 4;
compute sum label total of n on a
select case when level < 3 then 'x' else 'y' end a, 'v'||level b, level n from dual connect by level <= 4;
compute sum avg of n on a
select case when level < 3 then 'x' else 'y' end a, 'v'||level b, level n from dual connect by level <= 4;
break on report
compute count of b on report
compute sum of n on report
select case when level < 3 then 'x' else 'y' end a, 'v'||level b, level n from dual connect by level <= 4;
set linesize 40
column c format a10
break on a on report
compute sum of n on a report
select 'k' a, 'b'||level b, 'c' c, level n from dual connect by level <= 2;
exit
