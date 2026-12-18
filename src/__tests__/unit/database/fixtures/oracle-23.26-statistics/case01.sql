set tab off
select case when 1 = 1 then 'read' else 'cached' end eq from dual;
select case when 2 > 1 then 'read' else 'cached' end gt from dual;
select case when 13 > 7 then 'read' else 'cached' end gt2 from dual;
select case when 1 = 2 then 'read' else 'cached' end ne from dual;
select case when 2 >= 1 then 'read' else 'cached' end ge from dual;
select case when 1 < 2 then 'read' else 'cached' end lt from dual;
select case when 1 <> 2 then 'read' else 'cached' end df from dual;
select case when 'a' = 'a' then 'read' else 'cached' end se from dual;
select case when 2 > 1 and 1 = 1 then 'read' else 'cached' end an from dual;
select case when 1 = 2 then 'cached' else 'read' end ne from dual;
select case when 1 = 1 or 2 > 1 then 'read' else 'cached' end orr from dual;
select case when 1 = 1 and 2 = 2 then 'read' else 'cached' end an2 from dual;
select case when not 1 = 2 then 'read' else 'cached' end nt from dual;
select case 1 when 1 then 'read' else 'cached' end sm from dual;
select case 2 when 1 then 'cached' else 'read' end sm2 from dual;
select case when null is null then 'read' else 'cached' end nl from dual;
select decode(1, 1, 'read', 'cached') de from dual;
exit
