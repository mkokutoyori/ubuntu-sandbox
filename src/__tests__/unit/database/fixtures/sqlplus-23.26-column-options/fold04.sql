set pagesize 30 linesize 40 feedback off
column b format a5
column b heading 'x' zork
column b
column b print truncated fold_after
column b
column b fold_after zork
column b
column b fold_before -1
column b
column b fold_a fold_b off
column b
column b on
column b clear
column a format a20 fold_after
column b format a20
select 'a' a, 'b' b, 'c' c from dual;
column a clear
column b clear
column b format a38 fold_after
select 'a' a, 'b' b, 'c' c from dual;
exit
