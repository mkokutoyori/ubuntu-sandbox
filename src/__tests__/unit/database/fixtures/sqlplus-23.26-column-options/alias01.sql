set pagesize 30 linesize 40 feedback off
column b newline
column b
column b clear
column b entmap off
column b
column b entmap on
column b
column b entmap
column b
column b clear
column a alias aa
column a
column aa
break on aa skip 1
compute count of b on aa
select mod(level,2) a, 'b' b from dual connect by level <= 3 order by 1;
column a clear
column b newline 3
column b
select 'a' a, 'b' b, 'c' c from dual;
column b clear
column b nul
column b
column b new_v x old_v y
column b
column b jus
column b
column b hea
column b
column b for
column b
exit
