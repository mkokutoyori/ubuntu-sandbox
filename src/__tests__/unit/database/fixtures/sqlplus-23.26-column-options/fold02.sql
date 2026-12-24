set pagesize 30 linesize 40 feedback off
column a format a15 heading 'A1|A2'
column b format a15
column c format a15
select 'a' a, 'b' b, 'c' c from dual;
column a heading 'A'
column c heading 'C1|C2'
select 'a' a, 'b' b, 'c' c from dual;
column c heading 'C'
column a fold_after
column b fold_before
select 'a' a, 'b' b, 'c' c from dual;
column a clear
column b clear
column b fold_after
column c fold_before
select 'a' a, 'b' b, 'c' c, 'd' d from dual;
column b clear
column c clear
column a format a15
column b format a25 fold_after
select 'a' a, 'b' b, 'c' c, 'd' d from dual;
column b clear
column b fold_after
set heading off
select 'a' a, 'b' b, 'c' c from dual;
set heading on
set pagesize 0
select 'a' a, 'b' b, 'c' c from dual;
exit
