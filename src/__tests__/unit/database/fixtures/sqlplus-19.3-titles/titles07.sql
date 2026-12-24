set feedback off
column g new_value vg
column g2 old_value og
column c new_value vc
select 3 g, 4 g2, 'txt' c from dual;
define vg
define og
define vc
column g format 999.9
select 2.5 g, 5 g2, 'x' c from dual;
define vg
ttitle left 'G=' vg ' OG=' og skip 1
select 'zz' c from dual;
select 1 x from dual where 1=0;
define vg
define og
exit
