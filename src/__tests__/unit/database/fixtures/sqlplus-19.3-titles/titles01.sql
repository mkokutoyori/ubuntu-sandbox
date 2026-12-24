set pagesize 14 linesize 60 feedback off
prompt === A old-form ttitle
ttitle 'Sales Report'
select level n, 'name'||level nm from dual connect by level <= 3;
prompt === B new-form left center right
ttitle left 'Left' center 'Mid' right 'Right' skip 1
select level n from dual connect by level <= 2;
prompt === C ttitle listing and show
ttitle
show ttitle
prompt === D btitle old form
ttitle off
btitle 'The End'
select level n from dual connect by level <= 2;
prompt === E btitle listing
btitle
show btitle
btitle off
prompt === F page number
ttitle left 'Page ' sql.pno skip 2
select level n from dual connect by level <= 2;
prompt === G pagination with titles pagesize 8
set pagesize 8
ttitle center 'T' skip 1
btitle center 'B'
select level n from dual connect by level <= 7;
prompt === H off on
ttitle off
btitle off
select 1 x from dual;
ttitle on
select 1 x from dual;
prompt === I new_value noprint
ttitle off
btitle off
set pagesize 14
column nm new_value vnm noprint
ttitle left 'Name: ' vnm skip 1
select 'abc' nm, 1 x from dual;
prompt === J ttitle col / bold / format
ttitle col 10 'Ten' skip 1 left 'Next'
select 1 x from dual;
prompt === K errors
ttitle left
ttitle zork 'x'
ttitle skip
ttitle col
ttitle format
exit
