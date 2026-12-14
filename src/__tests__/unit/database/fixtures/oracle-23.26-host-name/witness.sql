set feedback on
column machine format a20
select machine from v$session where sid = sys_context('userenv','sid');
exit
