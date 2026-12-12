column v heading 'longheading'
select 'x' v from dual;
select 'xyz' v from dual;
select 12 v from dual;
select sysdate v from dual;
column v format a5
select 'x' v from dual;
column v clear
select 'x' longname from dual;
select 'x' "Mixed Case" from dual;
column w heading 'a|bcd'
select 'x' w from dual;
column w heading 'ab' justify right
select 'x' w from dual;
select cast('x' as char(1)) "LONGCHAR" from dual;
select cast(null as varchar2(2)) "NULLCOL" from dual;
select 1 n, 'x' "LONGERNAME" from dual;
column v heading 'hh' format a1
select 'xyz' v from dual;
exit
