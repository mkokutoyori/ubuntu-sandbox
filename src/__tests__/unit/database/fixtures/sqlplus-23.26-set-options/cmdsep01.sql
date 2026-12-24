set feedback off
set cmdsep on
set pagesize 20; show pagesize
show linesize;show pagesize;
prompt a;b
prompt 'a;b'
set cmdsep +
prompt a+b
ttitle 'x+y' + show ttitle
ttitle off
column a format a5 + column a
prompt  lead + prompt  two
set cmdsep off
prompt a+b;c
exit
