set pagesize 14 linesize 40 feedback off tab off
prompt === R21 ttitle on when undefined
ttitle on
ttitle
select 1 x from dual;
prompt === R1 single unquoted word
ttitle Sales
select 1 x from dual;
prompt === R2 two quoted strings
ttitle 'a' 'b'
select 1 x from dual;
prompt === R3 bar
ttitle 'one|two||three'
select 1 x from dual;
prompt === R4 bold
ttitle left 'bb' bold 'cc' skip 1
select 1 x from dual;
prompt === R6 _page
set define off
define _page = 'Page &P2'
set define on
ttitle 'pg'
select 1 x from dual;
undefine _page
ttitle 'pg2'
select 1 x from dual;
prompt === R7 group
ttitle center 'a' 'b' skip 1 right 'Page:' format 999 sql.pno skip 1 left 'abcdefghij' col 3 'XY' skip 1 left 'abcdef' tab -3 'Z' skip 1 left 'L' right 'R' left 'M' skip 1 left 'one' skip 0 'two' skip 1
select 1 x from dual;
prompt === R15 long title
ttitle center 'a very long title text here that exceeds forty chars' skip 1 right 'rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrr'
select 1 x from dual;
prompt === R18 format a5 on text
ttitle left format a5 'abcdefgh' skip 1 left format 990.99 1.5 skip 1
select 1 x from dual;
prompt === R8 pagesize 0
ttitle center 'T' skip 1
set pagesize 0
select 1 x from dual;
set pagesize 14 heading off
prompt === R8b heading off
select 1 x from dual;
set heading on
prompt === R9 no rows
set feedback 6
select 1 x from dual where 1=0;
prompt === R10 pno across queries
ttitle left 'P' sql.pno skip 1
set pagesize 6
select level n from dual connect by level <= 3;
select level n from dual connect by level <= 3;
prompt === R12 feedback with btitle
btitle left 'BOT' skip 1
set feedback 1
select level n from dual connect by level <= 2;
btitle off
prompt === R11 new_value per page old_value btitle
set feedback off pagesize 7
column g new_value vg
column g2 old_value og
ttitle left 'G=' vg skip 1
btitle left 'OG=' og
select trunc((level+1)/2) g, trunc((level+1)/2) g2, level n from dual connect by level <= 6;
btitle off
column g clear
column g2 clear
prompt === R13 errors
ttitle left 'x
ttitle
ttitle col x
ttitle
ttitle skip x
ttitle
ttitle left format
ttitle
ttitle tab
ttitle
ttitle off
ttitle
btitle off
btitle
prompt === R14 abbrev
tti left 'ab' skip 1
ttitl
btit left 'b' skip 1
bti
tt
prompt === R22 substitution
define sv = subst
ttitle left '&sv' skip 1
ttitle
exit
