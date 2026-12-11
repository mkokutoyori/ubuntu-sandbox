set pagesize 14 linesize 40 feedback off tab off
ttitle left 'ok' skip 1
prompt === tab b
ttitle left 'a' tab b
ttitle
prompt === tab 3x
ttitle left 'a' tab 3x 'c'
ttitle
prompt === skip 2x
ttitle left 'a' skip 2x 'c'
ttitle
select 1 x from dual;
prompt === col 5x
ttitle left 'a' col 5x 'c'
ttitle
prompt === tab end
ttitle left 'a' tab
select 1 x from dual;
prompt === format end
ttitle left 'a' format
ttitle
prompt === center end
ttitle left 'a' center
select 1 x from dual;
prompt === ON inside
ttitle left 'a' on
ttitle
ttitle left 'b' off
ttitle
select 1 x from dual;
exit
