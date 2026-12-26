set lines 170
create table system.zvc (a number, b number, c number generated always as (a * 2), d number);
alter table system.zvc drop column a;
alter table system.zvc drop (b, a);
alter table system.zvc set unused column a;
alter table system.zvc rename column a to z;
alter table system.zvc modify a varchar2(10);
alter table system.zvc drop column c;
alter table system.zvc drop column a;
drop table system.zvc purge;
