set pagesize 14 linesize 40 feedback off tab off
ttitle left 'ok' skip 1
prompt === left format
ttitle left format
ttitle
prompt === left 'a' format
ttitle left 'a' format
ttitle
prompt === format alone
ttitle format
ttitle
prompt === left 'a' format 'x'
ttitle left 'a' format 'x'
ttitle
select 1 x from dual;
prompt === tab bcd quoted
ttitle left 'q' skip 1
ttitle left 'a' tab 'bcd' 'e'
ttitle
prompt === tab b render
ttitle left 'a' tab b 'c' skip 1 left 'a' tab 3x 'c'
select 1 x from dual;
prompt === col render
ttitle left 'a' col 5x 'c'
select 1 x from dual;
prompt === col x after text
ttitle left 'q' skip 1
ttitle left 'a' col x
ttitle
exit
