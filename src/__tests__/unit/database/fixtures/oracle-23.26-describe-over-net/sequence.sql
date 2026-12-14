set feedback on
connect system/oracle@localhost:1521/FREEPDB1
create sequence q82;
create synonym yq82 for q82;
desc q82
desc yq82
desc system.q82
drop synonym yq82;
drop sequence q82;
exit
