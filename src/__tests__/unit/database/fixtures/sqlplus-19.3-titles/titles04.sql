set pagesize 14 linesize 40 feedback off tab off
prompt === Q1 on undefined long statement
ttitle on
select 1 aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa, 2 bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb from dual;
select 1 x
from dual;
ttitle off
prompt === Q2 bold variants
ttitle left 'a' bold 'b'
select 1 x from dual;
ttitle bold 'b' skip 2 left 'c'
select 1 x from dual;
ttitle left 'a' bold 'b' skip 1 left 'c' 'd' skip 1
select 1 x from dual;
prompt === Q3 char new_value
column nm new_value vnm noprint
ttitle left '[' vnm ']' skip 1 left '[' format a2 vnm ']' skip 1 left '[' format a6 vnm ']' skip 1
select 'abcd' nm, 1 x from dual;
column nm clear
prompt === Q4 skip x and tab
ttitle left 'a' skip x 'b'
select 1 x from dual;
ttitle left 'a' tab 'b'
select 1 x from dual;
ttitle left 'a' col 'b'
ttitle
prompt === Q5 old btitle bar
ttitle off
btitle 'one|two'
set pagesize 9
select 1 x from dual;
btitle off
prompt === Q6 newpage
set pagesize 14
ttitle left 'T' skip 1
set newpage 2
select 1 x from dual;
set newpage 0
select 1 x from dual;
set newpage none
select 1 x from dual;
set newpage 1
prompt === Q10 bar in new form
ttitle left 'a|b' skip 1
select 1 x from dual;
prompt === Q11 lno in btitle
ttitle left 'L' sql.lno skip 1
btitle left 'B' sql.lno
set pagesize 8
select 1 x from dual;
btitle off
prompt === Q13 sqlcode
select 1/0 from dual;
ttitle left 'C' sql.sqlcode skip 1
select 1 x from dual;
prompt === Q14 numformat
set numformat 999
ttitle left 'P' sql.pno skip 1
select 1 x from dual;
set numformat ""
set numwidth 4
select 1 x from dual;
exit
