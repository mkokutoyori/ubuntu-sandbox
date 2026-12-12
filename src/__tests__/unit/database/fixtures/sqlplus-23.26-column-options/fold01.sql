set pagesize 20 linesize 40 feedback off
column b fold_after
column b
select 'a' a, 'b' b, 'c' c from dual connect by level <= 2;
column b fold_after 2
column b
select 'a' a, 'b' b, 'c' c from dual connect by level <= 2;
column b clear
column b fold_before
column b
select 'a' a, 'b' b, 'c' c from dual connect by level <= 2;
column b fold_before 0
column b
select 'a' a, 'b' b, 'c' c from dual;
column b clear
column c fold_after
select 'a' a, 'b' b, 'c' c from dual connect by level <= 2;
column c clear
column a fold_before
select 'a' a, 'b' b, 'c' c from dual connect by level <= 2;
exit
