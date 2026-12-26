set serveroutput on lines 130
create user zerr identified by "Zerr#2026x" quota unlimited on users;
create table zerr.zt (id number, v varchar2(10), n number);
create table zerr.zs (id number, v varchar2(10));
insert into zerr.zs select level, 's' || level from dual connect by level < 4;
create view zerr.zp as select id, v from zerr.zt;
create view zerr.zv as select id, v from zerr.zt;
create or replace trigger zerr.tv instead of insert on zerr.zv for each row begin insert into zerr.zt values (:new.id, :new.v, 0); end;
/
insert all into zerr.zp values (id, v) select id, v from zerr.zs;
insert all when id = 1 then into zerr.zt values (id, v, 9) else into zerr.zv values (id, v) select id, v from zerr.zs;
merge into zerr.zv using (select * from zerr.zs) s on (zv.id = s.id) when not matched then insert values (s.id, s.v);
merge into zerr.zv d using zerr.zs on (d.id = zs.id) when not matched then insert values (zs.id, zs.v);
merge into zerr.zp using zerr.zs s on (zp.id = s.id) when matched then update set v = 'mm' when not matched then insert values (s.id, s.v);
merge into zerr.zp using zerr.zs s on (zp.id = s.id) when matched then update set v = 'mm' when not matched then insert values (s.id, s.v);
insert into zerr.zv select id, v, 3 from zerr.zs;
insert into zerr.zv (id) select id, v from zerr.zs;
insert into zerr.zv (id, nosuch) select id, v from zerr.zs;
insert into zerr.zp select id, v from zerr.zs where id = 1;
select * from zerr.zt order by id, v, n;
drop user zerr cascade;
exit
