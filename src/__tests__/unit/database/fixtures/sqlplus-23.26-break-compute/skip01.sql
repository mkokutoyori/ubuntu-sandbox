set pagesize 10 linesize 40 feedback off
break on g skip 1
select trunc((level-1)/3) g, level n from dual connect by level <= 14;
break on g skip 2
select trunc((level-1)/2) g, level n from dual connect by level <= 10;
column n word_wrapped
break on g
compute sum of n on g
select trunc((level-1)/2) g, level n from dual connect by level <= 4;
column n clear
column b format a6 truncated
compute count of b on g
select trunc((level-1)/2) g, 'b' b from dual connect by level <= 4;
column b format a6 wrapped
select trunc((level-1)/2) g, 'b' b from dual connect by level <= 4;
column b format a6 word_wrapped
select trunc((level-1)/2) g, 'b' b from dual connect by level <= 4;
exit
