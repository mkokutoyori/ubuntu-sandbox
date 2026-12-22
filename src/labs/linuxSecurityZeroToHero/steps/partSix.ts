import type { TutorialStep } from '@/labs/tutorial/engine';
import { linux } from './builders';

const DEPOT = 'depot@192.168.20.20';
const DEPOT_PASSWORD = 'Sept-souris-grises-42';

export const PART_SIX_STEPS: readonly TutorialStep[] = [
  linux('ch24-empreinte', 'SRV-TILLEULS', 'cd /srv/dossiers\nwc -c patients.csv\nsha256sum patients.csv\necho -n "Moka" | sha256sum\necho -n "moka" | sha256sum', [
    /^[0-9a-f]{64}  patients\.csv\n[0-9a-f]{64}  -\n[0-9a-f]{64}  -$/m,
  ]),
  linux('ch24-controle', 'SRV-TILLEULS', 'cd /srv/dossiers\nsha256sum patients.csv > /root/empreintes.txt\nsha256sum -c /root/empreintes.txt\nsed -i "s/vaccin rage/vaccin typhus/" patients.csv\nsha256sum -c /root/empreintes.txt\necho "code de retour : $?"', [
    /^patients\.csv: OK\npatients\.csv: FAILED\nsha256sum: WARNING: 1 computed checksum did NOT match\ncode de retour : 1$/m,
  ]),
  linux('ch24-reparer', 'SRV-TILLEULS', 'cd /srv/dossiers\nsed -i "s/vaccin typhus/vaccin rage/" patients.csv\nsha256sum -c /root/empreintes.txt', [/^patients\.csv: OK$/m]),
  linux('ch24-symetrique', 'SRV-TILLEULS', 'cd /root\nopenssl enc -aes-256-cbc -pbkdf2 -pass pass:Moka-dort-au-soleil -in /srv/dossiers/patients.csv -out patients.enc\nls -l patients.enc\nhead -c 48 patients.enc | xxd', [
    /^-rw-r--r-- 1 root root \d+ .* patients\.enc$/m, /^00000000: 5361 6c74 6564 5f5f .*  Salted__/m,
  ]),
  linux('ch24-dechiffrer', 'SRV-TILLEULS', 'cd /root\nopenssl enc -d -aes-256-cbc -pbkdf2 -pass pass:Moka-dort-au-soleil -in patients.enc | head -n 2\nopenssl enc -d -aes-256-cbc -pbkdf2 -pass pass:moka-dort-au-soleil -in patients.enc -out rate.csv\necho "code de retour : $?"', [
    /^id;animal;espece;proprietaire;telephone;dernier_soin\n1;Moka;chat;/m, /^bad decrypt\n[0-9A-F]{16}:error:1C800064:Provider routines:/m, /^code de retour : 1$/m,
  ]),
  linux('ch24-paire', 'SRV-SAUVEGARDE', 'cd /root\nopenssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 -quiet -out clinique.key\nopenssl pkey -in clinique.key -pubout -out clinique.pub\nls -l clinique.key clinique.pub\ncat clinique.pub', [
    /^-rw------- 1 root root +\d+ .* clinique\.key$/m, /^-rw-r--r-- 1 root root +\d+ .* clinique\.pub$/m, /^-----BEGIN PUBLIC KEY-----$/m,
  ]),
  linux('ch24-dans-la-cle', 'SRV-SAUVEGARDE', 'cd /root\nopenssl pkey -in clinique.key -noout -check\nopenssl pkey -in clinique.key -noout -text_pub | head -n 4\nopenssl pkey -in clinique.key -noout -text_pub | tail -n 1', [
    /^Key is valid\nPublic-Key: \(3072 bit\)\nModulus:$/m, /^Exponent: 65537 \(0x10001\)$/m,
  ]),
  linux('ch24-depot', 'SRV-SAUVEGARDE', `useradd -m -s /bin/bash -c "Depot des sauvegardes" depot\necho "depot:${DEPOT_PASSWORD}" | chpasswd\ncp /root/clinique.pub /home/depot/\nls -l /home/depot`, [
    /^-rw-r--r-- 1 root root +\d+ .* clinique\.pub$/m,
  ]),
  linux('ch24-recuperer', 'SRV-TILLEULS', `cd /root\nscp ${DEPOT}:clinique.pub .\nls -l clinique.pub`, [/^-rw-r--r-- 1 root root +\d+ .* clinique\.pub$/m], { typed: DEPOT_PASSWORD }),
  linux('ch24-direct', 'SRV-TILLEULS', 'cd /root\necho "Le code du coffre est 4807" > message.txt\nopenssl pkeyutl -encrypt -pubin -inkey clinique.pub -in message.txt -out message.enc\nls -l message.txt message.enc\nopenssl pkeyutl -decrypt -pubin -inkey clinique.pub -in message.enc', [
    /^-rw-r--r-- 1 root root +384 .* message\.enc$/m, /^A private key is needed for this operation\npkeyutl: Error initializing context$/m,
  ]),
  linux('ch24-trop-gros', 'SRV-TILLEULS', 'cd /root\ntar czf dossiers.tgz -C /srv dossiers\nls -l dossiers.tgz\nopenssl pkeyutl -encrypt -pubin -inkey clinique.pub -in dossiers.tgz -out dossiers.enc', [
    /^Public Key operation error$/m, /data too large for key size/,
  ]),
  linux('ch24-enveloppe', 'SRV-TILLEULS', 'cd /root\nopenssl rand -hex 32 > session.key\ncat session.key\nopenssl enc -aes-256-cbc -pbkdf2 -pass file:session.key -in dossiers.tgz -out dossiers.tgz.enc\nopenssl pkeyutl -encrypt -pubin -inkey clinique.pub -in session.key -out session.key.enc\nshred -u session.key\nls -l dossiers.tgz.enc session.key*', [
    /^[0-9a-f]{64}$/m, /^-rw-r--r-- 1 root root +384 .* session\.key\.enc$/m,
  ], { forbids: [/ session\.key$/m] }),
  linux('ch24-signer', 'SRV-TILLEULS', 'cd /root\nopenssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out tilleuls.key\nopenssl pkey -in tilleuls.key -pubout -out tilleuls.pub\nopenssl dgst -sha256 -sign tilleuls.key -out dossiers.sig dossiers.tgz.enc\nls -l tilleuls.key dossiers.sig\ncat tilleuls.pub', [
    /^-rw------- 1 root root +\d+ .* tilleuls\.key$/m, /^-rw-r--r-- 1 root root +7[0-2] .* dossiers\.sig$/m,
  ]),
  linux('ch24-envoyer', 'SRV-TILLEULS', `cd /root\nscp dossiers.tgz.enc session.key.enc dossiers.sig tilleuls.pub ${DEPOT}:`, [/dossiers\.tgz\.enc/, /tilleuls\.pub/], { typed: DEPOT_PASSWORD }),
  linux('ch24-verifier', 'SRV-SAUVEGARDE', 'cd /home/depot\nopenssl dgst -sha256 -verify tilleuls.pub -signature dossiers.sig dossiers.tgz.enc\ncp dossiers.tgz.enc copie.enc\necho x >> copie.enc\nopenssl dgst -sha256 -verify tilleuls.pub -signature dossiers.sig copie.enc\necho "code de retour : $?"\nrm copie.enc', [
    /^Verified OK\nVerification failure\ncode de retour : 1$/m,
  ]),
  linux('ch24-ouvrir', 'SRV-SAUVEGARDE', 'cd /home/depot\nopenssl pkeyutl -decrypt -inkey /root/clinique.key -in session.key.enc -out /root/session.key\nopenssl enc -d -aes-256-cbc -pbkdf2 -pass file:/root/session.key -in dossiers.tgz.enc -out /root/dossiers.tgz\ntar tzf /root/dossiers.tgz\nshred -u /root/session.key', [
    /^dossiers\/patients\.csv$/m,
  ]),
  linux('ch24-menage', 'SRV-TILLEULS', 'cd /root\nshred -u message.txt dossiers.tgz\nrm -f patients.enc rate.csv message.enc dossiers.enc\nls', [/clinique\.pub/, /tilleuls\.key/], { forbids: [/message/] }),
];
