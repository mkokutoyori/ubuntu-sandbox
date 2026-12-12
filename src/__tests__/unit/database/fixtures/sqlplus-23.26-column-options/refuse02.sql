set feedback off
prompt === ali
column b ali
column b
column b clear
prompt === new_v
column b new_v
column b
column b clear
prompt === old_v
column b old_v
column b
column b clear
prompt === like
column b like
column b
column b clear
prompt === entmap
column b entmap
column b
column b clear
prompt === fold_a
column b fold_a
column b
column b clear
prompt === newline fold_before
column b newline fold_before
column b
column b clear
prompt === cle
column b cle
column b
column b clear
prompt === clear format a5
column b clear format a5
column b
column b clear
prompt === format a5 clear
column b format a5 clear
column b
column b clear
prompt === jus
column b jus
column b
column b clear
prompt === nul
column b nul
column b
column b clear
prompt === print noprint
column b print noprint
column b
column b clear
prompt === noprint print
column b noprint print
column b
column b clear
prompt === on off
column b on off
column b
column b clear
prompt === heading
column b heading
column b
column b clear
prompt === format
column b format
column b
column b clear
prompt === fold_after 1 2
column b fold_after 1 2
column b
column b clear
prompt === fold_after -
column b fold_after -
column b
column b clear
prompt === fold_after +3
column b fold_after +3
column b
column b clear
prompt === fold_after 1.5
column b fold_after 1.5
column b
column b clear
prompt === alias 'q r'
column b alias 'q r'
column b
column b clear
prompt === alias 1x
column b alias 1x
column b
column b clear
prompt === alias use
column a alias aa
column aa format a5
column a
column aa
column aa clear
column a
column a alias aa
break on a
compute count of aa on a
select 1 a, 'x' b from dual;
column b alias aa
column aa
column a
exit
