set feedback off tab off
create table t84 (s varchar2(10), p varchar2(10), e varchar2(5));
insert into t84 values ('ab', 'a\b', '\');
insert into t84 values ('a_b', 'a\_b', '\');
select case when 'ab' like 'a\b' escape '\' then 1 else 0 end x from dual;
select case when 'a' like 'a\' escape '\' then 1 else 0 end x from dual;
select case when 'ab' like 'a\' || 'b' escape '\' then 1 else 0 end x from dual;
select case when 'ab' not like 'a\b' escape '\' then 1 else 0 end x from dual;
select case when 'ab' like 'a' || 'b' || '\' escape '\' then 1 else 0 end x from dual;
select case when 'ab' like ('a\b') escape '\' then 1 else 0 end x from dual;
select case when 'a' like 'a' escape '\\' then 1 else 0 end x from dual;
select case when 'a' like 'a' escape '' then 1 else 0 end x from dual;
select case when 'a' like 'a' escape null then 1 else 0 end x from dual;
select case when 'ab' like 'a' escape '\' || 'x' then 1 else 0 end x from dual;
select case when null like 'a' escape '\\' then 1 else 0 end x from dual;
select case when 'ab' like null escape '\\' then 1 else 0 end x from dual;
select case when 'ab' like 'a\b' escape '\\' then 1 else 0 end x from dual;
select s from t84 where s like p escape e;
select s from t84 where s like 'a\_b' escape e;
select s from t84
 where s
 like
 p escape e;
select count(*) from t84 where s not like 'a\' escape '\';
drop table t84 purge;
exit
