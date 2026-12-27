set serveroutput on lines 130
create user zerr identified by "Zerr#2026x" quota unlimited on users;
create table zerr.zt (id number, v varchar2(10), n number);
create table zerr.zs (id number, v varchar2(10));
insert into zerr.zs select level, 's' || level from dual connect by level < 4;
create view zerr.zv as select id, v from zerr.zt;
create or replace trigger zerr.tv instead of insert or update or delete on zerr.zv for each row
begin
  if inserting then dbms_output.put_line('ins ' || :new.id || ' ' || :new.v); insert into zerr.zt values (:new.id, :new.v, 0);
  elsif updating then dbms_output.put_line('upd ' || :old.id || ' ' || :new.v); update zerr.zt set v = :new.v where id = :old.id;
  else dbms_output.put_line('del ' || :old.id); delete from zerr.zt where id = :old.id; end if;
end;
/
insert into zerr.zv select id, v from zerr.zs;
insert into zerr.zv (v, id) select v, id + 10 from zerr.zs where id < 3;
insert into zerr.zv select id, v from zerr.zs where 1 = 0;
insert into zerr.zv (id) select id from zerr.zs where id = 1;
insert into zerr.zv select id from zerr.zs;
insert into zerr.zv select id + 100, v from zerr.zv where id < 3;
insert into zerr.zv values (50, 'v');
insert all into zerr.zv values (id, v) into zerr.zt values (id, v, 9) select id + 200 id, v from zerr.zs where id = 1;
merge into zerr.zv using zerr.zs s on (zv.id = s.id) when matched then update set v = 'mm' when not matched then insert values (s.id, s.v);
select id, v, n from zerr.zt order by id, n;
drop view zerr.zv;
create or replace trigger zerr.tr before insert or update or delete on zerr.zt for each row
begin
  dbms_output.put_line(case when inserting then 'I' end || case when updating then 'U' end || case when deleting then 'D' end || ' ' || :new.id ||
    ' id=' || case when updating('ID') then 'T' else 'F' end || ' v=' || case when updating('V') then 'T' else 'F' end || ' n=' || case when updating('N') then 'T' else 'F' end);
end;
/
delete from zerr.zt;
insert into zerr.zt values (1, 'a', 1);
insert into zerr.zt (id, n) values (2, 1);
update zerr.zt set n = 2 where id = 1;
delete from zerr.zt where id = 2;
merge into zerr.zt using zerr.zs s on (zt.id = s.id) when matched then update set n = 0 when not matched then insert values (s.id, s.v, 1);
merge into zerr.zt using zerr.zs s on (zt.id = s.id) when matched then update set v = 'x' where s.id = 1 delete where s.id = 1 when not matched then insert values (s.id, s.v, 1);
merge into zerr.zt using zerr.zs s on (zt.id = s.id) when not matched then insert (id) values (s.id);
drop user zerr cascade;
exit
