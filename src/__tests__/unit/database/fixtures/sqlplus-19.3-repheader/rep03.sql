set pagesize 14 linesize 40 feedback off
repheader Hello
repheader
select 1 n from dual;
repheader center Hello
repheader
select 1 n from dual;
repheader page
repheader
select 1 n from dual;
repheader PAGE center 'b' skip 2 right 'c'
repheader
select 1 n from dual;
repheader off
repfooter left 'f1' skip 1 left 'f2'
select level n from dual connect by level <= 2;
repfooter bold 'bf'
select 1 n from dual;
repfooter off
repheader 'abc
repheader
repheader col x 'a'
repheader
define v=VV
repheader left v ' ' &v
repheader
select 1 n from dual;
set pagesize 0
select 1 n from dual;
set pagesize 14
column n new_value nv
repheader left 'nv=' nv
repfooter left 'nv=' nv
select level n from dual connect by level <= 3;
exit
