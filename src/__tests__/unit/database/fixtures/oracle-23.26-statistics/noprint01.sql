set feedback off
column v new_value v noprint
prompt A
select 1 v from dual;
prompt B
select level v from dual connect by level <= 3;
prompt C
set feedback on
select 1 v from dual;
prompt D
set heading off
select 1 v from dual;
prompt E
set heading on
column w noprint
select 1 v, 2 w from dual;
prompt F
select 1 v, 2 w from dual where 1 = 0;
prompt G
set pagesize 0
select 1 v from dual;
prompt H
exit
