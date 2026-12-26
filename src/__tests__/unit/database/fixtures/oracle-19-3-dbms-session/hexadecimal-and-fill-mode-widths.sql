set define off tab off lines 200
select '['||to_char(18,'FM000X')||']' a,'['||to_char(18,'000X')||']' b,'['||to_char(18,'0XXX')||']' c,'['||to_char(18,'XXXX')||']' d,'['||to_char(18,'FMXXXX')||']' e from dual;
select '['||to_char(255,'xx')||']' a,'['||to_char(255,'Xx')||']' b,'['||to_char(255,'xX')||']' c,'['||to_char(255,'X')||']' d,'['||to_char(0,'XX')||']' e,'['||to_char(0,'0X')||']' f from dual;
select '['||to_char(-1,'XX')||']' a from dual;
select '['||to_char(10.5,'XX')||']' a, '['||to_char(11.5,'fm0x')||']' b from dual;
select to_char(12,'9X') from dual;
select to_char(12,'X9') from dual;
select to_char(12,'X0') from dual;
select to_char(12,'X.X') from dual;
select to_char(12,'00X') a, to_char(12,'fm0XXXXXXX') b from dual;
select to_char(18,'FM000X') a, to_char(18,'FM9990') b, '['||to_char(18,'FM9990')||']' c, to_char(18,'fmxxxx') e from dual;
select '['||to_char(level,'FM000X')||']' a from dual connect by level<3;
select upper(to_char(18,'FM9990')) c, substr(to_char(18,'FM9990')||'abc',2) d, rpad(to_char(18,'FM9990'),9) e, trim(to_char(18,'9990')) f, (to_char(18,'FM9990')) g from dual;
select '['||to_char(date '2020-01-04','fmDay')||']' h, to_char(date '2020-01-04','fmDay') i, '['||to_char(18)||']' j, '['||to_char(18.5)||'x' k, to_char(18) l from dual;
select replace(to_char(18,'FM9990'),'1','xx') a, lower('A'||to_char(18,'FM9990')) b, lpad(to_char(18,'FM9990'),3,'*') c, nvl(to_char(18,'FM9990'),'z') d from dual;
