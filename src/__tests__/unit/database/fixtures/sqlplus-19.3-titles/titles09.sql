set pagesize 14 linesize 40 feedback off tab off
prompt === print with title
ttitle left 'T' skip 1
variable b number
exec :b := 7
print b
prompt === center then skip then text
ttitle center 'x' skip 1 'y' skip 1 right 'r' skip 1 'z'
select 1 x from dual;
prompt === format zz
ttitle left format zz sql.pno skip 1
ttitle
select 1 x from dual;
prompt === left only and skip only
ttitle left
select 1 x from dual;
ttitle skip
select 1 x from dual;
prompt === tab alone old form
ttitle tab
select 1 x from dual;
prompt === describe with title
ttitle left 'T' skip 1
desc dual
exit
