set pagesize 30 linesize 40 feedback off
column a format a15 heading 'AAA'
column b format a15
column c format a15 null 'none'
column a
column c
select 'a' a, 'b' b, cast(null as varchar2(1)) c from dual connect by level <= 2;
column b noprint
select 'a' a, 'b' b, 'c' c from dual;
column b print
column c off
column c
select 'a' a, 'b' b, 'c' c from dual;
column zz
exit
