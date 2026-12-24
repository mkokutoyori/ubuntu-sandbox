cat > /tmp/a.rcv <<'Q'
sql "alter system switch logfile";
sql "alter system switch logfile";
sql "alter system switch logfile";
sql "alter system switch logfile";
list archivelog all;
Q
rman target / < /tmp/a.rcv > /tmp/a.txt
sed -n '/List of Archived/,$p' /tmp/a.txt
set -- $(grep -E '^[0-9]+ +1 ' /tmp/a.txt | tail -4 | awk '{print $1, $3}')
P1=$(grep 'Name:' /tmp/a.txt | tail -4 | sed -n 1p | awk '{print $2}'); P2=$(grep 'Name:' /tmp/a.txt | tail -4 | sed -n 2p | awk '{print $2}')
K1=$1 S1=$2 K2=$3 S2=$4 K3=$5 S3=$6 K4=$7 S4=$8
cat > /tmp/b.rcv <<Q
crosscheck archivelog $K1;
crosscheck archivelog $K1, $K2;
crosscheck archivelog '$P1';
crosscheck archivelog '$P1', '$P2';
crosscheck archivelog 99999;
crosscheck archivelog '/nope.arc';
crosscheck archivelog sequence $S1;
crosscheck archivelog sequence between $S1 and $S3;
crosscheck archivelog from sequence = $S4;
crosscheck archivelog like '/opt%';
crosscheck archivelog like '/nope%';
crosscheck archivelog $K1 device type disk;
crosscheck archivelog all tag 'x';
list archivelog $K1;
list archivelog '$P1';
list archivelog 99999;
list archivelog '/nope.arc';
list copy of archivelog $K1;
change archivelog $K1 validate;
change archivelog '$P1' validate;
change archivelog '$P1' unavailable;
list archivelog $K1;
change archivelog $K1 available;
change archivelog $K1, $K2 keep forever;
change archivelog '$P1' uncatalog;
catalog archivelog '$P1';
delete archivelog $K2;
delete noprompt archivelog $K2;
delete force noprompt archivelog '$P1';
delete noprompt archivelog 99999;
delete noprompt archivelog '/nope.arc';
delete noprompt archivelog like '/nope%';
delete noprompt force archivelog $K3;
delete noprompt archivelog sequence $S4 device type disk;
delete noprompt archivelog $K2;
crosscheck foreign archivelog all;
delete noprompt foreign archivelog all;
crosscheck backupset of database root;
crosscheck archivelog sequence $S1 incarnation 1;
Q
cat /tmp/b.rcv; echo =====; rman target / < /tmp/b.rcv
