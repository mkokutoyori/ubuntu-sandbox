set pagesize 14 linesize 60 feedback off tab off
prompt === M0 listing before any title
ttitle
btitle
show ttitle
show btitle
prompt === M1 center new form ls60
ttitle center 'a' skip 1 center 'ab' skip 1 center 'abc' skip 1 center 'abcd' skip 1 center 'abcde' skip 1 center 'abcdef' skip 1
select 1 x from dual;
set linesize 61
prompt === M1b center new form ls61
select 1 x from dual;
prompt === M2 old form ls61 widths
ttitle 'a'
select 1 x from dual;
ttitle 'abcd'
select 1 x from dual;
set linesize 60
prompt === M2b old form ls60 widths
ttitle 'a'
select 1 x from dual;
ttitle 'abcd'
select 1 x from dual;
ttitle 'abcde'
select 1 x from dual;
prompt === M4 concatenation and no trailing skip
ttitle left 'a' 'b' right 'z'
select 1 x from dual;
prompt === M4b center skip 2 then left
ttitle center 'x' skip 2 left 'y'
select 1 x from dual;
prompt === M5 col tab
ttitle left 'x' col 20 'y' tab 5 'z' skip 1
select 1 x from dual;
prompt === M6 format pno
ttitle left 'Page:' format 999 sql.pno skip 1
select 1 x from dual;
prompt === M7 sql vars
ttitle left sql.user skip 1 left sql.release skip 1 left sql.lno skip 1 left sql.sqlcode skip 1 left sql.pno skip 1
select 1 x from dual;
prompt === M8 define var and bare word
define dv = hello
ttitle left dv skip 1 left undefinedword skip 1 left 'q' dv skip 1
select 1 x from dual;
prompt === M12 uppercase listing
TTITLE LEFT 'X' SKIP 1
ttitle
prompt === M17 double quotes
ttitle left "dq" skip 1
select 1 x from dual;
prompt === M18 bold
ttitle left 'bb' bold skip 1
select 1 x from dual;
prompt === M21 unquoted old form
ttitle Sales Report
select 1 x from dual;
ttitle
exit
