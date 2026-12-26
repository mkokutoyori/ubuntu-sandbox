set lines 170 pages 100
create table system.zp (id number constraint zppk primary key, u number constraint zpu unique rely, w number constraint zpw unique);
create table system.zc (id number, constraint zcfk foreign key (id) references system.zp rely);
create table system.zc (id number, constraint zcfk foreign key (id) references system.zp (w) rely);
create table system.zc (id number, constraint zcfk foreign key (id) references system.zp (u) rely);
alter table system.zp modify constraint zpu norely;
alter table system.zc add constraint zcf2 foreign key (id) references system.zp norely;
alter table system.zc add constraint zcf3 foreign key (id) references system.zp (zz) rely;
create table system.zd (id number, v number constraint zdpk primary key, constraint zdfk foreign key (id) references system.zd rely);
create table system.zd (id number, v number constraint zdpk primary key rely, constraint zdfk foreign key (id) references system.zd rely);
drop table system.zc purge;
drop table system.zd purge;
drop table system.zp purge;
