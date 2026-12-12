set pagesize 50 linesize 20 feedback off
column b format a15
break on a skip 1 on report
compute count of b on a report
compute sum of n on a report
set recsep off
select case when level < 3 then 'x' else 'y' end a, 'v'||level b, level n from dual connect by level <= 3;
set recsep each
select case when level < 3 then 'x' else 'y' end a, 'v'||level b, level n from dual connect by level <= 3;
exit
