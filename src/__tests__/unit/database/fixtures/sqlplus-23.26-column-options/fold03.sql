set pagesize 30 linesize 40 feedback off
column b fold_a
column b
column b fold_b
column b
column b clear
column b zork
column b
column b fold_after word_wrapped justify right noprint fold_before null 'n' heading 'H' format a3
column b
column b clear
column b fold_after 3 format a4
column b
column b clear
column a format a15
column b format a15 fold_after
column c format a15
select 'a' a, 'b' b, 'c' c, 'd' d from dual connect by level <= 2;
column a fold_after
select 'a' a, 'b' b, 'c' c, 'd' d from dual connect by level <= 2;
column a clear
column b clear
column c clear
column b heading 'B1|B2' fold_after
select 'a' a, 'b' b, 'c' c from dual connect by level <= 2;
column b clear
column b fold_after
break on a skip 1
compute count of c on a
select mod(level,2) a, 'b' b, 'c' c from dual connect by level <= 3 order by 1;
set recsep off
select mod(level,2) a, 'b' b, 'c' c from dual connect by level <= 3 order by 1;
exit
