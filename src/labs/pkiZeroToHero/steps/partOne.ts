import type { TutorialStep } from '@/labs/tutorial/engine';
import { linux } from './builders';

const RECIPE = "La recette du Combelune : 480 litres de lait cru, 33 degres, 12 mois de cave.";

export const PART_ONE_STEPS: readonly TutorialStep[] = [
  linux('ch02-qui-suis-je', 'PC-ADMIN', 'hostname\nip -br addr show eth0\nopenssl version', [/^pc-admin$/m, /192\.168\.50\.10\/24/, /^OpenSSL 3\.0\.2 /m]),
  linux('ch02-noms', 'PC-ADMIN', 'ping -c 1 srv-web\ndig +short pki.combelune.example', [/1 received/, /^192\.168\.60\.10$/m]),
  linux('ch02-boutique', 'PC-CLIENT', 'curl http://boutique.combelune.example/', [/Fruitiere de Combelune - la boutique/]),
  linux('ch02-ermite', 'AC-RACINE', 'ip -br link show eth0\nping -c 1 192.168.60.10', [/DOWN/, /unreachable/i]),

  linux('ch03-etiquette', 'PC-ADMIN', "mkdir -p /root/atelier && cd /root/atelier\necho 'Meule 1187, Combelune, 12 mois, affineur Anselme' > etiquette.txt\nsha256sum etiquette.txt", [/^[0-9a-f]{64} {2}etiquette\.txt$/m]),
  linux('ch03-un-chiffre', 'PC-ADMIN', "sed 's/12 mois/18 mois/' etiquette.txt > falsifiee.txt\nsha256sum falsifiee.txt", [/^[0-9a-f]{64} {2}falsifiee\.txt$/m]),
  linux('ch03-taille', 'PC-ADMIN', "ls -lh /usr/bin/openssl | awk '{print $5}'\nsha256sum /usr/bin/openssl", [/^[0-9a-f]{64} {2}\/usr\/bin\/openssl$/m]),
  linux('ch03-controle', 'PC-ADMIN', 'sha256sum etiquette.txt > empreintes.sha256\nsha256sum -c empreintes.sha256\ncp falsifiee.txt etiquette.txt\nsha256sum -c empreintes.sha256', [/^etiquette\.txt: OK$/m, /^etiquette\.txt: FAILED$/m, /1 computed checksum did NOT match/]),
  linux('ch03-reparer', 'PC-ADMIN', "sed -i 's/18 mois/12 mois/' etiquette.txt\nsha256sum -c empreintes.sha256", [/^etiquette\.txt: OK$/m]),
  linux('ch03-anciennes', 'PC-ADMIN', 'md5sum etiquette.txt\nsha1sum etiquette.txt\nsha384sum etiquette.txt', [/^[0-9a-f]{32} {2}etiquette/m, /^[0-9a-f]{40} {2}etiquette/m, /^[0-9a-f]{96} {2}etiquette/m]),
  linux('ch03-hmac', 'PC-ADMIN', "openssl dgst -sha256 -hmac 'cave-numero-3' etiquette.txt\nopenssl dgst -sha256 -hmac 'cave-numero-4' etiquette.txt", [/^HMAC-SHA2?-?256\(etiquette\.txt\)= [0-9a-f]{64}$/m]),

  linux('ch04-recette', 'PC-ADMIN', `echo '${RECIPE}' > recette.txt\nopenssl enc -aes-256-cbc -pbkdf2 -k 'Trois-vaches-rousses' -in recette.txt -out recette.enc\nhead -c 48 recette.enc | xxd`, [/Salted__/]),
  linux('ch04-dechiffrer', 'PC-ADMIN', "openssl enc -d -aes-256-cbc -pbkdf2 -k 'Trois-vaches-rousses' -in recette.enc\nopenssl enc -d -aes-256-cbc -pbkdf2 -k 'Trois-vaches-noires' -in recette.enc -out rate.txt", [/33 degres/, /bad decrypt/]),
  linux('ch04-abimer', 'PC-ADMIN', "{ head -c 40 recette.enc; printf XXXX; tail -c +45 recette.enc; } > abimee.enc\nopenssl enc -d -aes-256-cbc -pbkdf2 -k 'Trois-vaches-rousses' -in abimee.enc -out abimee.txt; echo \"code $?\"\ntr -c '[:print:]\\n' '?' < abimee.txt", [/^code 0$/m, /12 mois de cave/]),
  linux('ch04-paire', 'PC-ADMIN', 'openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 -out boite.key\nopenssl pkey -in boite.key -pubout -out boite.pub\nls -l boite.*\ncat boite.pub', [/-rw------- .*boite\.key$/m, /BEGIN PUBLIC KEY/]),
  linux('ch04-boite-aux-lettres', 'PC-ADMIN', "echo 'Code de la cave : 7731' > code.txt\nopenssl pkeyutl -encrypt -pubin -inkey boite.pub -in code.txt -out code.enc\nls -l code.txt code.enc | awk '{print $5, $9}'\nopenssl pkeyutl -decrypt -inkey boite.key -in code.enc", [/^384 code\.enc$/m, /^Code de la cave : 7731$/m]),
  linux('ch04-trop-gros', 'PC-ADMIN', 'openssl pkeyutl -encrypt -pubin -inkey boite.pub -in /etc/services -out services.enc', [/data too large for key size/]),
  linux('ch04-hybride', 'PC-ADMIN', 'openssl rand -out session.key 32\nopenssl enc -aes-256-cbc -pbkdf2 -pass file:session.key -in /etc/services -out services.enc\nopenssl pkeyutl -encrypt -pubin -inkey boite.pub -in session.key -out session.key.enc\nls -l /etc/services services.enc session.key.enc | awk \'{print $5, $9}\'', [/^384 session\.key\.enc$/m]),
  linux('ch04-courbes', 'PC-ADMIN', 'openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out ines.key\nopenssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out anselme.key\nopenssl pkey -in ines.key -pubout -out ines.pub\nopenssl pkey -in anselme.key -pubout -out anselme.pub\nwc -c boite.key ines.key boite.pub ines.pub', [/ines\.pub$/m]),
  linux('ch04-secret-commun', 'PC-ADMIN', 'openssl pkeyutl -derive -inkey ines.key -peerkey anselme.pub | xxd -p -c 32\nopenssl pkeyutl -derive -inkey anselme.key -peerkey ines.pub | xxd -p -c 32', [/^([0-9a-f]{64})\n\1$/m]),

  linux('ch05-signer', 'PC-ADMIN', 'openssl dgst -sha256 -sign anselme.key -out etiquette.sig etiquette.txt\nls -l etiquette.sig | awk \'{print $5, $9}\'\nopenssl dgst -sha256 -verify anselme.pub -signature etiquette.sig etiquette.txt', [/^Verified OK$/m]),
  linux('ch05-falsifier', 'PC-ADMIN', 'openssl dgst -sha256 -verify anselme.pub -signature etiquette.sig falsifiee.txt', [/^Verification failure$/m]),
  linux('ch05-autre-cle', 'PC-ADMIN', 'openssl dgst -sha256 -verify ines.pub -signature etiquette.sig etiquette.txt', [/^Verification failure$/m]),

  linux('ch05-deux-fois', 'PC-ADMIN', 'openssl dgst -sha256 -sign anselme.key -out seconde.sig etiquette.txt\ncmp -s etiquette.sig seconde.sig || echo differentes\nopenssl dgst -sha256 -verify anselme.pub -signature seconde.sig etiquette.txt', [/^differentes$/m, /^Verified OK$/m]),

  linux('ch06-publier', 'PC-ADMIN', 'scp anselme.pub etiquette.txt etiquette.sig root@srv-web:/var/www/site/\nssh root@srv-web ls /var/www/site', [/etiquette\.sig/]),
  linux('ch06-client', 'PC-CLIENT', 'mkdir -p /root/achats && cd /root/achats\ncurl -s -O http://boutique.combelune.example/anselme.pub\ncurl -s -O http://boutique.combelune.example/etiquette.txt\ncurl -s -O http://boutique.combelune.example/etiquette.sig\nopenssl dgst -sha256 -verify anselme.pub -signature etiquette.sig etiquette.txt', [/^Verified OK$/m]),
  linux('ch06-faussaire', 'PC-FAUSSAIRE', "apt install -y nginx > /dev/null 2>&1\ncd /var/www/html\necho 'Meule 1187, Combelune, 36 mois, affineur Anselme' > etiquette.txt\nopenssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out /root/moi.key\nopenssl pkey -in /root/moi.key -pubout -out anselme.pub\nopenssl dgst -sha256 -sign /root/moi.key -out etiquette.sig etiquette.txt\nls", [/etiquette\.sig/]),
  linux('ch06-detourne', 'PC-CLIENT', "echo '203.0.113.66 boutique.combelune.example' >> /etc/hosts\ncurl -s -O http://boutique.combelune.example/anselme.pub\ncurl -s -O http://boutique.combelune.example/etiquette.txt\ncurl -s -O http://boutique.combelune.example/etiquette.sig\nopenssl dgst -sha256 -verify anselme.pub -signature etiquette.sig etiquette.txt\ncat etiquette.txt", [/^Verified OK$/m, /36 mois/]),
  linux('ch06-ranger', 'PC-CLIENT', "sed -i '/203.0.113.66/d' /etc/hosts\ncurl -s http://boutique.combelune.example/etiquette.txt", [/12 mois/]),
  linux('ch06-exercice', 'PC-ADMIN', "echo 'Blanche, la cave 3 chauffe. Anselme' > mot.txt\nopenssl dgst -sha256 -sign anselme.key -out mot.sig mot.txt\nopenssl pkeyutl -encrypt -pubin -inkey boite.pub -in mot.txt -out mot.enc\nopenssl pkeyutl -decrypt -inkey boite.key -in mot.enc | tee recu.txt\nopenssl dgst -sha256 -verify anselme.pub -signature mot.sig recu.txt", [/^Blanche, la cave 3 chauffe\. Anselme$/m, /^Verified OK$/m]),
];
