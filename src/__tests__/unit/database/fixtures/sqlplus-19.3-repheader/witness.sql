set pagesize 10 linesize 40
ttitle left 'T' sql.pno
btitle left 'B' sql.pno
select level n from dual connect by level <= 12;
ttitle off
btitle off
select level n from dual connect by level <= 3;
exit
