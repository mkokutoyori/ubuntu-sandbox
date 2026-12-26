set lines 170 pages 100
column constraint_name format a12
create table system.zp (id number constraint zppk primary key, v number constraint zpnn not null);
create table system.zc (id number, constraint zcfk foreign key (id) references system.zp);
alter table system.zc modify constraint zcfk rely;
alter table system.zp modify constraint zppk rely;
alter table system.zc modify constraint zcfk rely;
alter table system.zp modify constraint zppk norely;
alter table system.zp modify constraint zpnn rely;
select constraint_name, status, validated, rely from dba_constraints where owner = 'SYSTEM' and constraint_name in ('ZPPK','ZCFK','ZPNN') order by 1;
alter table system.zc modify constraint zcfk norely;
alter table system.zp modify constraint zppk norely;
alter table system.zc modify constraint zcfk rely disable novalidate;
alter table system.zc drop constraint zcfk;
alter table system.zc add constraint zcfk foreign key (id) references system.zp rely disable novalidate;
alter table system.zc add constraint zcfk2 foreign key (id) references system.zp rely disable;
alter table system.zc add constraint zcfk3 foreign key (id) references system.zp rely;
select constraint_name, status, validated, rely from dba_constraints where owner = 'SYSTEM' and constraint_name in ('ZPPK','ZCFK','ZCFK2','ZCFK3','ZPNN') order by 1;
create table system.zd (id number constraint zdfk references system.zp rely);
create table system.zd (id number constraint zdfk references system.zp rely disable novalidate);
drop table system.zc purge;
drop table system.zd purge;
drop table system.zp purge;
