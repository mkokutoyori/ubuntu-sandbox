set pagesize 14 linesize 40 feedback off tab off
prompt === abbreviations
ttitle le 'a' ce 'b' r 'c' s 1 lef 'd' cen 'e' rig 'f' sk 2 left 'g' skip 1
select 1 x from dual;
prompt === format abbreviations
ttitle left for 999 sql.pno ' ' form 999 sql.pno ' ' forma 999 sql.pno skip 1
select 1 x from dual;
prompt === fo
ttitle left fo 999 sql.pno skip 1
select 1 x from dual;
prompt === bol / tabs / co
ttitle left 'a' bol 'b' skip 1
ttitle
select 1 x from dual;
ttitle left 'a' co 5 'b' skip 1
select 1 x from dual;
prompt === doubled quotes
ttitle left 'it''s' skip 1 left "say ""hi""" skip 1
select 1 x from dual;
ttitle
prompt === old form defined word
define sales = VARVAL
ttitle sales
select 1 x from dual;
prompt === new form variable formats char sql.user
ttitle left format a2 sql.user skip 1
select 1 x from dual;
prompt === show abbrev
show tti
show btitle
show btit
prompt === ttitle on after off keeps
ttitle off
ttitle on
ttitle
exit
