set pagesize 14 linesize 40 feedback off
repheader page 'x'
repheader
repheader off
repheader
repheader on
repheader
select 1 n from dual;
repheader page 'y'
repheader 'abc
repheader
repheader col x 'a'
repheader
select 1 n from dual;
repheader page
repheader off
repheader page
repheader
repfooter page 'z'
repfooter off
repfooter on
repfooter
select 1 n from dual;
repheader off
repheader page
repheader
exit
