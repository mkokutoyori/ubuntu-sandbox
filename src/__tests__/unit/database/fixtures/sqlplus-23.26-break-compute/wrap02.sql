set pagesize 50 linesize 80 feedback off
set recsep each
break on a skip 1
compute count of b on a
compute sum of n on a
select case when level < 3 then 'x' else 'y' end a, 'v'||level b, level n from dual connect by level <= 3;
set recsep wrap
column b format a5 word_wrapped
select case when level < 3 then 'x' else 'y' end a, 'vvv vvv'||level b, level n from dual connect by level <= 3;
set recsepchar '-'
set linesize 20
column b format a15
select case when level < 3 then 'x' else 'y' end a, 'v'||level b, level n from dual connect by level <= 3;
exit
