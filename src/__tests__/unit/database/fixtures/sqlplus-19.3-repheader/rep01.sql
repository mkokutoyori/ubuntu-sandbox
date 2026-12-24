set pagesize 14 linesize 40
show repheader
show repfooter
repheader 'Report Head'
repfooter 'Report Foot'
select level n from dual connect by level <= 3;
repheader
repfooter
show rephead
repheader off
repheader
select 1 n from dual;
repheader on
repheader left 'L' right 'R' skip 1 center 'C'
repfooter center 'end'
select level n from dual connect by level <= 3;
repheader page 'P'
select level n from dual connect by level <= 3;
repheader
ttitle 'Top'
btitle 'Bottom'
select level n from dual connect by level <= 3;
exit
