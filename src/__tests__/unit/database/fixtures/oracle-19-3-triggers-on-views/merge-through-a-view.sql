set serveroutput on lines 130
create user zerr identified by "Zerr#2026x" quota unlimited on users;
create user zerq identified by "Zerr#2026x";
grant create session to zerq;
create table zerr.zt (id number, v varchar2(10), n number);
create table zerr.zs (id number, v varchar2(10));
insert into zerr.zs select level, 's' || level from dual connect by level < 5;
insert into zerr.zt select level, 'a', level * 10 from dual connect by level < 4;
create view zerr.zr (code, label, twice) as select id, v, n * 2 from zerr.zt where n < 25;
create view zerr.zc as select id, v, n from zerr.zt where n < 25 with check option;
create view zerr.zg as select v, count(*) c from zerr.zt group by v;
create view zerr.zo as select id, v from zerr.zt with read only;
create view zerr.zj as select t.id, t.v, s.v w from zerr.zt t join zerr.zs s on (t.id = s.id);
merge into zerr.zr using zerr.zs s on (zr.code = s.id) when matched then update set label = s.v || zr.twice when not matched then insert (code, label) values (s.id, s.v);
select * from zerr.zt order by 1, 2;
merge into zerr.zr r using zerr.zs s on (r.code = s.id) when matched then update set r.twice = 1;
merge into zerr.zr r using zerr.zs s on (r.code = s.id) when matched then update set r.nosuch = 1;
merge into zerr.zr r using zerr.zs s on (r.id = s.id) when matched then update set r.label = 1;
merge into zerr.zr r using zerr.zs s on (r.code = s.id) when not matched then insert values (s.id, s.v);
merge into zerr.zr r using zerr.zs s on (r.code = s.id) when matched then update set r.label = 'z' where r.twice = 20 delete where r.label = 'z';
select * from zerr.zt order by 1, 2;
merge into zerr.zc using zerr.zs s on (zc.id = s.id) when matched then update set n = 100;
merge into zerr.zc using zerr.zs s on (zc.id = s.id) when not matched then insert values (s.id, s.v, 100);
merge into zerr.zc using zerr.zs s on (zc.id = s.id) when matched then update set n = 5;
merge into zerr.zg using zerr.zs s on (zg.v = s.v) when matched then update set c = 100;
merge into zerr.zo using zerr.zs s on (zo.id = s.id) when matched then update set v = 'r';
merge into zerr.zj using zerr.zs s on (zj.id = s.id) when matched then update set v = 'j';
grant select, update on zerr.zr to zerq;
grant select on zerr.zs to zerq;
commit;
conn zerq/"Zerr#2026x"
merge into zerr.zr r using zerr.zs s on (r.code = s.id) when matched then update set r.label = 'q';
merge into zerr.zr r using zerr.zs s on (r.code = s.id) when not matched then insert (code) values (s.id);
conn / as sysdba
select * from zerr.zt order by 1, 2;
drop user zerr cascade;
drop user zerq cascade;
exit
