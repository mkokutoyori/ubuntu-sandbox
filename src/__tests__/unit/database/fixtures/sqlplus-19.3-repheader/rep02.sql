set pagesize 10 linesize 40
repheader center 'x' sql.pno
repfooter right 'f' sql.pno
select level n from dual connect by level <= 12;
repheader page left 'pg'
repfooter page left 'pf'
select level n from dual connect by level <= 12;
ttitle left 'T' sql.pno
btitle left 'B' sql.pno
select level n from dual connect by level <= 12;
repheader off
repfooter off
select 1 n from dual where 1=0;
repheader on
repfooter on
select 1 n from dual where 1=0;
repf 'short'
reph 'sh'
rephe
repfo
repheade
repfoote
exit
