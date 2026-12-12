set pagesize 12 linesize 40 feedback off
break on g skip page
ttitle left 'T' sql.pno
btitle left 'B' sql.pno
select mod(level,2) g, level n from dual connect by level <= 5 order by 1, 2;
repheader left 'H' sql.pno
repfooter left 'F' sql.pno
select mod(level,2) g, level n from dual connect by level <= 5 order by 1, 2;
ttitle off
btitle off
select mod(level,2) g, level n from dual connect by level <= 5 order by 1, 2;
break on report
compute sum of n on report
select mod(level,2) g, level n from dual connect by level <= 5 order by 1, 2;
repheader page left 'HP'
repfooter page left 'FP'
select mod(level,2) g, level n from dual connect by level <= 5 order by 1, 2;
break on g skip page on report
compute sum of n on g report
ttitle left 'T' sql.pno
btitle left 'B' sql.pno
select mod(level,2) g, level n from dual connect by level <= 5 order by 1, 2;
exit
