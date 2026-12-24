set pagesize 30 linesize 40 feedback off
prompt === compute of break column
break on a
compute count of a on a
select 1 a, 'x' b from dual connect by level <= 2;
clear computes
clear breaks
prompt === compute of alias
column b alias bb
break on a
compute count of bb on a
select 1 a, 'x' b from dual connect by level <= 2;
clear computes
clear breaks
column b clear
prompt === compute on alias, break on name
column a alias aa
break on a
compute count of b on aa
select 1 a, 'x' b from dual connect by level <= 2;
clear computes
clear breaks
prompt === compute on name, break on alias
break on aa
compute count of b on a
select 1 a, 'x' b from dual connect by level <= 2;
clear computes
clear breaks
prompt === clear undefined
column zz clear
column zz cle format a3
prompt === break on alias, column of alias newer
column c alias aa
break on aa
compute count of b on aa
select 1 a, 'x' b, 'y' c from dual connect by level <= 2;
exit
