set tab off
select count(*) "sessions before" from v$session where username = 'SYS' and type = 'USER';
set autotrace on statistics
select count(*) "sessions on stats" from v$session where username = 'SYS' and type = 'USER';
set autotrace on explain
set autotrace off
select count(*) "sessions after" from v$session where username = 'SYS' and type = 'USER';
exit
