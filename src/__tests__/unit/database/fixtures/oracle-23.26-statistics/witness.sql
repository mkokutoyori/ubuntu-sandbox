set feedback on
set tab off
create table wt69 (a number);
insert into wt69 select level from dual connect by level <= 5;
commit;
select count(*) from wt69;
describe v$mystat
describe v$sesstat
drop table wt69 purge;
exit
