set lines 170 pages 100
create table system.zvm (id number, t varchar2(20), c number as (case when id = 1 then 2 end), v varchar2(60) as (t || id));
create index system.zm1 on system.zvm (case when id > 1 then 1 end);
create index system.zm2 on system.zvm (case t when 'a' then 1 end);
create index system.zm3 on system.zvm (case when id > 1 then 1 end || 'z', (case t when 'a' then 1 end) + 1);
set serverout on
begin
  for r in (select index_name, column_expression e from dba_ind_expressions where table_name = 'ZVM' order by 1, column_position) loop dbms_output.put_line('[' || r.e || ']'); end loop;
  for r in (select column_name, data_default e from dba_tab_columns where table_name = 'ZVM' and data_default is not null order by column_id) loop dbms_output.put_line('[' || r.e || ']'); end loop;
end;
/
insert into system.zvm (id, t) values (1, 'a');
alter table system.zvm add (w number as (id * 2), w2 number as (2 * id));
alter table system.zvm add (w number as (id * 2), w2 as (nope + 1));
alter table system.zvm add (w number as (id * 2));
alter table system.zvm add (w3 as (sysdate - id));
alter table system.zvm add (w3 as ((select 1 from dual)));
alter table system.zvm add (w3 as (w + 1));
alter table system.zvm add (w3 as (count(*)));
alter table system.zvm add (w3 as (rownum));
create index system.zm4 on system.zvm (id * 2);
create index system.zm5 on system.zvm (w);
create unique index system.zm6 on system.zvm (t || 'k');
insert into system.zvm (id, t) values (2, 'a');
insert into system.zvm (id, t) select 3, 'a' from dual;
insert into system.zvm (id, t) select 3, 'b' from dual union all select 4, 'b' from dual;
insert into system.zvm (id, t) values (5, 'c');
merge into system.zvm z using (select 'a' t from dual) s on (z.id = 5) when matched then update set z.t = s.t;
update system.zvm set t = 'q';
update system.zvm set t = t || 'q';
alter table system.zvm rename column t to tt;
insert into system.zvm (id, tt) values (7, 'cq');
select id, tt, c, v, w from system.zvm order by id;
drop index system.zm6;
insert into system.zvm (id, tt) values (7, 'cq');
alter index system.zm1 rebuild;
create unique index system.zm6 on system.zvm (tt || 'k');
alter table system.zvm modify tt varchar2(30);
alter table system.zvm modify id number(10);
drop table system.zvm purge;
