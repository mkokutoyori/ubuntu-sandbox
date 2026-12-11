set pagesize 8 linesize 40 feedback off
break on g
select mod(level,2) g, level n from dual connect by level <= 9 order by 1, 2;
break on g skip 1 on report
compute sum of n on g
select mod(level,2) g, level n from dual connect by level <= 9 order by 1, 2;
break on report on g on report
break
compute sum of n on report
select mod(level,2) g, level n from dual connect by level <= 3 order by 1, 2;
exit
