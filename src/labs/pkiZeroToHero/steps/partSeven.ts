import type { TutorialStep } from '@/labs/tutorial/engine';
import { SILENT, administrator, ios, linux, linuxAs, pasted, pem } from './builders';

const ISSUE = 'openssl ca -config emettrice.cnf -batch -notext -passin file:private/phrase';

const PERSON_PROFILE = [
  '',
  '[ v3_courrier ]',
  'basicConstraints       = critical, CA:FALSE',
  'keyUsage               = critical, digitalSignature, keyAgreement',
  'extendedKeyUsage       = emailProtection',
  'subjectKeyIdentifier   = hash',
  'authorityKeyIdentifier = keyid:always',
  'crlDistributionPoints  = URI:http://pki.combelune.example/emettrice-e1.crl',
  '',
  '[ v3_horodatage ]',
  'basicConstraints       = critical, CA:FALSE',
  'keyUsage               = critical, digitalSignature',
  'extendedKeyUsage       = critical, timeStamping',
  'subjectKeyIdentifier   = hash',
  'authorityKeyIdentifier = keyid:always',
  'crlDistributionPoints  = URI:http://pki.combelune.example/emettrice-e1.crl',
].join('\n');

const TIMESTAMP_AUTHORITY = [
  '[ tsa ]',
  'default_tsa       = combelune',
  '',
  '[ combelune ]',
  'serial            = /root/horodatage/serial',
  'crypto_device     = builtin',
  'signer_cert       = /root/horodatage/tsa.crt',
  'certs             = /root/emettrice/emettrice.crt',
  'signer_key        = /root/horodatage/tsa.key',
  'signer_digest     = sha256',
  'ess_cert_id_alg   = sha256',
  'default_policy    = 1.3.6.1.4.1.99999.1.1',
  'other_policies    = 1.3.6.1.4.1.99999.1.2',
  'digests           = sha256, sha384, sha512',
  'accuracy          = secs:1',
  'ordering          = yes',
  'tsa_name          = yes',
].join('\n');

const READER = "cd /root/atelier\n";

const requestFor = (file: string, name: string): string =>
  `openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout ${file}-mail.key -out ${file}-mail.csr -subj '/C=FR/O=Fruitiere de Combelune/CN=${name}' -addext 'subjectAltName=email:${file}@combelune.example' 2> /dev/null`;

const ROUTER_PROFILE = [
  '',
  '[ v3_routeur ]',
  'basicConstraints       = critical, CA:FALSE',
  'keyUsage               = critical, digitalSignature',
  'extendedKeyUsage       = serverAuth, clientAuth',
  'subjectKeyIdentifier   = hash',
  'authorityKeyIdentifier = keyid:always',
  'crlDistributionPoints  = URI:http://pki.combelune.example/emettrice-e1.crl',
].join('\n');

const trustpointOf = (host: string): string => [
  'crypto key generate rsa label VPN modulus 2048',
  'crypto pki trustpoint COMBELUNE',
  ' enrollment terminal',
  ` subject-name CN=${host}.combelune.example,O=Fruitiere de Combelune,C=FR`,
  ` fqdn ${host}.combelune.example`,
  ' rsakeypair VPN',
  ' revocation-check crl',
  ' exit',
].join('\n');

const signRouter = (host: string, request: string): string =>
  `${pasted(`${host}.csr`, request)}\n${ISSUE} -extensions v3_routeur -days 365 -in ${host}.csr -out ${host}.crt 2>&1 | grep -E "commonName|updated"\ncat ${host}.crt`;

const tunnelTo = (peer: string, from: string, to: string, exit: string): string => [
  'ip access-list extended TUNNEL',
  ` permit ip ${from} 0.0.0.255 ${to} 0.0.0.255`,
  ' exit',
  'crypto ikev2 proposal FORT',
  ' encryption aes-cbc-256',
  ' integrity sha256',
  ' group 19',
  ' exit',
  'crypto ikev2 policy FORT',
  ' proposal FORT',
  ' exit',
  'crypto ikev2 profile CERTIFICATS',
  ` match identity remote address ${peer} 255.255.255.255`,
  ' authentication remote rsa-sig',
  ' authentication local rsa-sig',
  ' pki trustpoint COMBELUNE',
  ' exit',
  'crypto ipsec transform-set FORT esp-gcm 256',
  ' mode tunnel',
  ' exit',
  'crypto map VPN 10 ipsec-isakmp',
  ` set peer ${peer}`,
  ' set transform-set FORT',
  ' set ikev2-profile CERTIFICATS',
  ' match address TUNNEL',
  ' exit',
  `interface ${exit}`,
  ' crypto map VPN',
].join('\n');

const WINDOWS_POLICY = [
  '[Version]',
  'Signature = "$Windows NT$"',
  '',
  '[NewRequest]',
  'Subject = "CN=srv-domaine.ad.combelune.example"',
  'KeyAlgorithm = RSA',
  'KeyLength = 2048',
  'HashAlgorithm = SHA256',
  'MachineKeySet = TRUE',
  'Exportable = FALSE',
  'RequestType = PKCS10',
  '',
  '[Extensions]',
  '2.5.29.17 = "{text}"',
  '_continue_ = "dns=srv-domaine.ad.combelune.example&"',
].join('\n');

export const PART_SEVEN_STEPS: readonly TutorialStep[] = [
  linux('ch30-profils', 'SRV-AC', `cd /root/emettrice\ncat >> emettrice.cnf <<'FIN'\n${PERSON_PROFILE}\nFIN\ngrep -c "" emettrice.cnf`, [/^\d+$/m]),
  linux('ch30-demandes', 'PC-ADMIN', `${READER}${requestFor('ines', 'Ines')}\n${requestFor('blanche', 'Blanche Perrodin')}\ncat ines-mail.csr blanche-mail.csr`, [/BEGIN CERTIFICATE REQUEST/], {
    capture: { CSR_MAIL: /((?:-----BEGIN CERTIFICATE REQUEST-----[\s\S]*?-----END CERTIFICATE REQUEST-----\s*){2})/ },
  }),
  linux('ch30-emettre', 'SRV-AC', `cat > deux.csr <<'FIN'\n$CSR_MAIL\nFIN\nawk '/BEGIN/ { n++ } { print > ("mail" n ".csr") }' deux.csr\n${ISSUE} -extensions v3_courrier -days 365 -in mail1.csr -out ines-mail.crt 2>&1 | grep -E "commonName|updated"\n${ISSUE} -extensions v3_courrier -days 365 -in mail2.csr -out blanche-mail.crt 2>&1 | grep -E "commonName|updated"\nrm deux.csr mail1.csr mail2.csr\ncat ines-mail.crt blanche-mail.crt`, [/Ines/, /Blanche Perrodin/, /BEGIN CERTIFICATE/], {
    capture: { CERT_INES: /(-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----)/, CERT_BLANCHE: /-----END CERTIFICATE-----\s+(-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----)/ },
  }),
  linux('ch30-signer', 'PC-ADMIN', `${pasted('ines-mail.crt', 'CERT_INES')}\n${pasted('blanche-mail.crt', 'CERT_BLANCHE')}\necho "Lundi, le Comte 18 mois passe a 24 euros le kilo." > lettre.txt\nopenssl cms -sign -text -in lettre.txt -signer ines-mail.crt -inkey ines-mail.key -certfile emettrice.crt -out signee.eml -from ines@combelune.example -to blanche@combelune.example -subject "Nouveau prix"\nhead -n 17 signee.eml`, [/multipart\/signed/, /24 euros/]),
  linux('ch30-verifier', 'PC-ADMIN', `openssl cms -verify -text -in signee.eml -signer expediteur.crt\nopenssl x509 -in expediteur.crt -noout -subject -ext subjectAltName`, [/CMS Verification successful/, /email:ines@combelune\.example/]),
  linux('ch30-falsifier', 'PC-ADMIN', `sed 's/24 euros/12 euros/' signee.eml > falsifiee.eml\nopenssl cms -verify -text -in falsifiee.eml -out /dev/null`, [/CMS Verification failure/]),
  linux('ch30-chiffrer', 'PC-ADMIN', 'openssl cms -encrypt -aes-256-cbc -in signee.eml -out secrete.eml -subject "Nouveau prix" blanche-mail.crt\nhead -n 9 secrete.eml', [/enveloped-data/]),
  linux('ch30-dechiffrer', 'PC-ADMIN', `openssl cms -decrypt -in secrete.eml -recip blanche-mail.crt -inkey blanche-mail.key -out ouverte.eml\nopenssl cms -verify -text -in ouverte.eml\nopenssl cms -decrypt -in secrete.eml -recip ines-mail.crt -inkey ines-mail.key -out /dev/null`, [/24 euros/, /CMS Verification successful/, /no matching recipient/]),
  linux('ch30-detacher', 'PC-ADMIN', `openssl cms -sign -binary -in recette.txt -signer ines-mail.crt -inkey ines-mail.key -certfile emettrice.crt -outform PEM -out recette.p7s\nopenssl cms -verify -binary -inform PEM -in recette.p7s -content recette.txt -out /dev/null\nopenssl cms -cmsout -print -inform PEM -in recette.p7s | grep -A 2 signingTime`, [/CMS Verification successful/, /signingTime/]),

  linux('ch31-certificat', 'SRV-AC', `mkdir -m 700 /root/horodatage\nopenssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout /root/horodatage/tsa.key -out /root/horodatage/tsa.csr -subj '/C=FR/O=Fruitiere de Combelune/CN=Combelune Horodatage' 2> /dev/null\n${ISSUE} -extensions v3_horodatage -days 365 -in /root/horodatage/tsa.csr -out /root/horodatage/tsa.crt 2>&1 | grep updated\nopenssl x509 -in /root/horodatage/tsa.crt -noout -ext extendedKeyUsage\necho 01 > /root/horodatage/serial\ncat > /root/horodatage/tsa.cnf <<'FIN'\n${TIMESTAMP_AUTHORITY}\nFIN`, [/Extended Key Usage: critical/, /Time Stamping/]),
  linux('ch31-question', 'PC-ADMIN', 'openssl ts -query -data recette.txt -sha256 -cert -out recette.tsq 2> /dev/null\nopenssl ts -query -in recette.tsq -text 2> /dev/null\nopenssl base64 -in recette.tsq', [/Hash Algorithm: sha256/, /Nonce: 0x/], { capture: { QUESTION: /Extensions:\s+([A-Za-z0-9+/=\n]+)/ } }),
  linux('ch31-reponse', 'SRV-AC', "cd /root/horodatage\nopenssl base64 -d > recette.tsq <<'FIN'\n$QUESTION\nFIN\nopenssl ts -reply -config tsa.cnf -queryfile recette.tsq -out recette.tsr 2> /dev/null\nopenssl base64 -in recette.tsr\ncd /root/emettrice", [/^[A-Za-z0-9+/=]{64}$/m], { capture: { REPONSE: /([A-Za-z0-9+/=\n]{200,})/ } }),
  linux('ch31-lire', 'PC-ADMIN', "openssl base64 -d > recette.tsr <<'FIN'\n$REPONSE\nFIN\nopenssl ts -reply -in recette.tsr -text 2> /dev/null", [/Status: Granted/, /Time stamp: Jan/, /Combelune Horodatage/]),
  linux('ch31-verifier', 'PC-ADMIN', 'openssl ts -verify -data recette.txt -in recette.tsr -CApath /etc/ssl/certs -untrusted emettrice.crt 2> /dev/null\ncp recette.txt recette-bis.txt; echo "Ajouter du cumin." >> recette-bis.txt\nopenssl ts -verify -data recette-bis.txt -in recette.tsr -CApath /etc/ssl/certs -untrusted emettrice.crt 2>&1 | grep -v configuration', [/Verification: OK/, /Verification: FAILED/, /message imprint mismatch/]),

  linux('ch32-comptes', 'SRV-WEB', 'useradd -m -s /bin/bash ines\nid ines', [/uid=\d+\(ines\)/]),
  linux('ch32-comptes-admin', 'PC-ADMIN', 'useradd -m -s /bin/bash ines\nid ines', [/uid=\d+\(ines\)/]),
  linuxAs('ines', 'ch32-avant', 'PC-ADMIN', 'ssh -o StrictHostKeyChecking=yes ines@srv-web.combelune.example hostname', [/host key is known for/, /Host key verification failed/]),
  linux('ch32-autorites', 'SRV-AC', "mkdir -m 700 /root/ssh && cd /root/ssh\nssh-keygen -q -t ed25519 -N '' -C 'Combelune SSH machines' -f ac_machines\nssh-keygen -q -t ed25519 -N '' -C 'Combelune SSH personnes' -f ac_personnes\ncat *.pub", [/Combelune SSH machines/, /Combelune SSH personnes/], {
    capture: { AC_MACHINES: /^(ssh-ed25519 \S+ Combelune SSH machines)$/m, AC_PERSONNES: /^(ssh-ed25519 \S+ Combelune SSH personnes)$/m },
  }),
  linux('ch32-cle-machine', 'SRV-WEB', 'cat /etc/ssh/ssh_host_ed25519_key.pub', [/^ssh-ed25519 /], { capture: { CLE_WEB: /^(ssh-ed25519 .*)$/m } }),
  linux('ch32-signer-machine', 'SRV-AC', "echo '$CLE_WEB' > srv-web.pub\nssh-keygen -s ac_machines -I srv-web -h -n srv-web.combelune.example -V +52w -z 1 srv-web.pub\ncat srv-web-cert.pub", [/Signed host key srv-web-cert\.pub/], { capture: { CERT_WEB: /^(ssh-ed25519-cert-v01@openssh\.com .*)$/m } }),
  linux('ch32-serveur', 'SRV-WEB', "echo '$CERT_WEB' > /etc/ssh/ssh_host_ed25519_key-cert.pub\necho '$AC_PERSONNES' > /etc/ssh/ac_personnes.pub\ncat > /etc/ssh/sshd_config.d/combelune.conf <<'FIN'\nHostCertificate /etc/ssh/ssh_host_ed25519_key-cert.pub\nTrustedUserCAKeys /etc/ssh/ac_personnes.pub\nFIN\nchmod 644 /etc/ssh/*.pub\nsshd -t && systemctl reload ssh\nsshd -T | grep -E 'hostcertificate|trustedusercakeys'", [/trustedusercakeys \/etc\/ssh\/ac_personnes\.pub/]),
  linux('ch32-connaitre', 'PC-ADMIN', "echo '@cert-authority *.combelune.example $AC_MACHINES' > /etc/ssh/ssh_known_hosts\nchmod 644 /etc/ssh/ssh_known_hosts\nls -l /etc/ssh/ssh_known_hosts", [/-rw-r--r--/]),
  linuxAs('ines', 'ch32-sans-question', 'PC-ADMIN', 'ssh -o StrictHostKeyChecking=yes -o BatchMode=yes ines@srv-web.combelune.example hostname', [/Permission denied/], { forbids: [/verification failed/] }),
  linuxAs('ines', 'ch32-ma-cle', 'PC-ADMIN', "ssh-keygen -q -t ed25519 -N '' -C ines -f ~/.ssh/id_ed25519\ncat ~/.ssh/id_ed25519.pub", [/^ssh-ed25519 .* ines$/m], { capture: { CLE_SSH_INES: /^(ssh-ed25519 .*)$/m } }),
  linux('ch32-signer-personne', 'SRV-AC', "echo '$CLE_SSH_INES' > ines.pub\nssh-keygen -s ac_personnes -I ines -n ines -V +8h -z 1 ines.pub\nssh-keygen -L -f ines-cert.pub\ncat ines-cert.pub", [/Signed user key/, /Valid: from/], { capture: { CERT_SSH_INES: /^(ssh-ed25519-cert-v01@openssh\.com .*)$/m } }),
  linuxAs('ines', 'ch32-entrer', 'PC-ADMIN', "echo '$CERT_SSH_INES' > ~/.ssh/id_ed25519-cert.pub\nssh -o BatchMode=yes ines@srv-web.combelune.example whoami\nssh -o BatchMode=yes root@srv-web.combelune.example whoami", [/^ines$/m, /Permission denied/]),
  linux('ch32-journal', 'SRV-WEB', 'grep "Accepted publickey for ines" /var/log/auth.log | tail -n 1', [/ID ines \(serial 1\) CA ED25519/]),
  linuxAs('ines', 'ch32-demain', 'PC-ADMIN', 'ssh -o BatchMode=yes ines@srv-web.combelune.example whoami', [/Permission denied/], { advanceMs: 32_400_000 }),

  linux('ch33-profil', 'SRV-AC', `cd /root/emettrice\ncat >> emettrice.cnf <<'FIN'\n${ROUTER_PROFILE}\nFIN\nopenssl x509 -in emettrice.crt -noout -fingerprint -sha1\ncat emettrice.crt`, [/BEGIN CERTIFICATE/], { capture: { ANCRE_VPN: pem('CERTIFICATE') } }),
  ios('ch33-point', 'R-ALPAGE', `enable\nconfigure terminal\n${trustpointOf('r-alpage')}`, [/Generating 2048 bit RSA keys/]),
  ios('ch33-authentifier', 'R-ALPAGE', 'crypto pki authenticate COMBELUNE', [/Fingerprint SHA1/, /Do you accept this certificate\? \[yes\/no\]: yes/, /accepted/], { dialogue: true, typed: '$ANCRE_VPN\nquit\nyes' }),
  ios('ch33-demander', 'R-ALPAGE', 'crypto pki enroll COMBELUNE', [/BEGIN CERTIFICATE REQUEST/], { capture: { CSR_ALPAGE: pem('CERTIFICATE REQUEST') } }),
  linux('ch33-signer', 'SRV-AC', signRouter('r-alpage', 'CSR_ALPAGE'), [/BEGIN CERTIFICATE/], { capture: { CERT_ALPAGE: pem('CERTIFICATE') } }),
  ios('ch33-importer', 'R-ALPAGE', 'crypto pki import COMBELUNE certificate', [/successfully imported/], { dialogue: true, typed: '$CERT_ALPAGE\nquit' }),
  ios('ch33-voir', 'R-ALPAGE', 'end\nshow crypto pki certificates COMBELUNE verbose', [/cn=r-alpage\.combelune\.example/, /ecdsa-with-SHA/], { head: 24 }),
  ios('ch33-point-siege', 'R-COMBELUNE', `enable\nconfigure terminal\n${trustpointOf('r-combelune')}`, [/Generating 2048 bit RSA keys/]),
  ios('ch33-authentifier-siege', 'R-COMBELUNE', 'crypto pki authenticate COMBELUNE', [/accepted/], { dialogue: true, typed: '$ANCRE_VPN\nquit\nyes' }),
  ios('ch33-demander-siege', 'R-COMBELUNE', 'crypto pki enroll COMBELUNE', [/BEGIN CERTIFICATE REQUEST/], { capture: { CSR_SIEGE: pem('CERTIFICATE REQUEST') } }),
  linux('ch33-signer-siege', 'SRV-AC', signRouter('r-combelune', 'CSR_SIEGE'), [/BEGIN CERTIFICATE/], { capture: { CERT_SIEGE: pem('CERTIFICATE') } }),
  ios('ch33-importer-siege', 'R-COMBELUNE', 'crypto pki import COMBELUNE certificate', [/successfully imported/], { dialogue: true, typed: '$CERT_SIEGE\nquit' }),
  ios('ch33-tunnel', 'R-ALPAGE', `configure terminal\ninterface Loopback0\n description Reseau du chalet\n ip address 192.168.70.1 255.255.255.0\n exit\nip route 192.168.50.0 255.255.255.0 203.0.113.1\n${tunnelTo('203.0.113.1', '192.168.70.0', '192.168.50.0', 'GigabitEthernet0/0')}\nend\nwrite memory`, [/OK/], { forbids: [/Invalid input/] }),
  ios('ch33-tunnel-siege', 'R-COMBELUNE', `ip route 192.168.70.0 255.255.255.0 203.0.113.20\n${tunnelTo('203.0.113.20', '192.168.50.0', '192.168.70.0', 'GigabitEthernet0/2')}\nend\nwrite memory`, [/OK/], { forbids: [/Invalid input/] }),
  linux('ch33-ping', 'PC-ADMIN', 'ping -c 3 192.168.70.1', [/ 0% packet loss/]),
  ios('ch33-session', 'R-COMBELUNE', 'show crypto ikev2 sa\nshow crypto ipsec sa | include encaps|decaps', [/READY/, /Auth sign: RSA, Auth verify: RSA/, /encaps: [1-9]/]),
  ios('ch33-listes', 'R-COMBELUNE', 'show crypto pki crls', [/emettrice-e1\.crl/]),
  linux('ch33-revoquer', 'SRV-AC', `openssl ca -config emettrice.cnf -revoke r-alpage.crt -crl_reason keyCompromise -passin file:private/phrase 2>&1 | tail -n 2\npublier-crl`, [/Database updated/i]),
  ios('ch33-encore-la', 'R-COMBELUNE', 'clear crypto ikev2 sa', SILENT),
  linux('ch33-ping-encore', 'PC-ADMIN', 'ping -c 3 192.168.70.1 | tail -n 2', [/ 0% packet loss/]),
  ios('ch33-rafraichir', 'R-COMBELUNE', 'configure terminal\ncrypto pki crl request COMBELUNE\nend\nclear crypto ikev2 sa', [/CONFIG_I/]),
  linux('ch33-ping-refuse', 'PC-ADMIN', 'ping -c 3 192.168.70.1 | tail -n 2', [/100% packet loss/]),
  ios('ch33-journal', 'R-COMBELUNE', 'show logging | include REVOKED', [/CERTIFICATE_REVOKED/], { tail: 1 }),

  administrator('ch34-foret', 'SRV-DOMAINE', '$restauration = ConvertTo-SecureString "Restaure-la-foret-1904" -AsPlainText -Force\nInstall-WindowsFeature AD-Domain-Services -IncludeManagementTools | Out-Null\nInstall-ADDSForest -DomainName ad.combelune.example -DomainNetbiosName COMBELUNE -SafeModeAdministratorPassword $restauration -Force | Out-Null', SILENT),
  administrator('ch34-domaine', 'SRV-DOMAINE', 'Get-ADDomain | Format-List DNSRoot, NetBIOSName', [/DNSRoot\s+: ad\.combelune\.example/], { advanceMs: 60_000 }),
  administrator('ch34-redirecteur', 'SRV-DOMAINE', 'Add-DnsServerForwarder -IPAddress 192.168.60.1\nResolve-DnsName srv-ac.combelune.example | Format-List Name, IPAddress', [/IPAddress : 192\.168\.60\.10/]),
  administrator('ch34-role', 'SRV-DOMAINE', 'Install-WindowsFeature ADCS-Cert-Authority -IncludeManagementTools', [/True\s+No\s+Success/]),
  administrator('ch34-autorite', 'SRV-DOMAINE', 'Install-AdcsCertificationAuthority -CAType EnterpriseSubordinateCa -CACommonName "Combelune Windows W1" -CADistinguishedNameSuffix "O=Fruitiere de Combelune,C=FR" -KeyLength 3072 -OutputCertRequestFile C:\\w1.req -Force | Out-Null', [/WARNING: The Active Directory Certificate Services installation is incomplete/]),
  administrator('ch34-demande', 'SRV-DOMAINE', 'Get-Content C:\\w1.req', [/BEGIN NEW CERTIFICATE REQUEST/], { capture: { DEMANDE_W1: pem('NEW CERTIFICATE REQUEST') } }),
  linux('ch34-signer', 'AC-RACINE', `cd /root/racine2\n${pasted('w1.req', 'DEMANDE_W1')}\nopenssl ca -config racine.cnf -extensions v3_emettrice -days 1825 -in w1.req -out w1.crt -notext -batch`, [/Database updated/i], { typed: 'Le chaudron attendra la prochaine neige', tail: 6 }),
  linux('ch34-rapporter', 'AC-RACINE', 'cat w1.crt', [/BEGIN CERTIFICATE/], { capture: { CERT_W1: pem('CERTIFICATE') } }),
  linux('ch34-racine', 'SRV-AC', 'cat /root/releve/racine-r2.crt', [/BEGIN CERTIFICATE/], { capture: { CERT_RACINE_R2: pem('CERTIFICATE') } }),
  administrator('ch34-installer', 'SRV-DOMAINE', "Set-Content C:\\w1.crt '$CERT_W1'\ncertutil -installcert C:\\w1.crt", [/0x800b0109/]),
  administrator('ch34-ancre', 'SRV-DOMAINE', "Set-Content C:\\racine-r2.crt '$CERT_RACINE_R2'\ncertutil -addstore Root C:\\racine-r2.crt\ncertutil -installcert C:\\w1.crt", [/Certificate "Combelune Racine R2" added to store/, /-installCert command completed successfully/]),
  administrator('ch34-modeles', 'SRV-DOMAINE', 'Get-Service CertSvc\nGet-CATemplate | Format-Table Name', [/Running\s+CertSvc/, /WebServer/]),
  administrator('ch34-politique', 'SRV-DOMAINE', `@'\n${WINDOWS_POLICY}\n'@ | Set-Content C:\\demande.inf\ncertreq -new C:\\demande.inf C:\\demande.req`, [/CertReq: Request Created/]),
  administrator('ch34-soumettre', 'SRV-DOMAINE', 'certreq -submit -config "SRV-DOMAINE\\Combelune Windows W1" -attrib "CertificateTemplate:WebServer" C:\\demande.req C:\\demande.cer\ncertreq -accept C:\\demande.cer', [/Certificate retrieved\(Issued\) Issued/, /Installed Certificate:/]),
  administrator('ch34-magasin', 'SRV-DOMAINE', 'Get-ChildItem Cert:\\LocalMachine\\My | Format-List Subject, Issuer, NotAfter, HasPrivateKey', [/Issuer\s+: CN=Combelune Windows W1, O=Fruitiere de Combelune, C=FR/, /HasPrivateKey : True/]),
  administrator('ch34-voler', 'SRV-DOMAINE', "$mdp = ConvertTo-SecureString 'Etable-et-genepi' -AsPlainText -Force\nGet-ChildItem Cert:\\LocalMachine\\My | Export-PfxCertificate -FilePath C:\\copie.pfx -Password $mdp", [/Cannot export non-exportable private key/]),
  administrator('ch34-montrer', 'SRV-DOMAINE', 'Get-Content C:\\demande.cer', [/BEGIN CERTIFICATE/], { capture: { CERT_DOMAINE: pem('CERTIFICATE') } }),
  linux('ch34-verifier', 'SRV-AC', `cd /root/releve\n${pasted('w1.crt', 'CERT_W1')}\n${pasted('domaine.crt', 'CERT_DOMAINE')}\nopenssl verify -no-CApath -CAfile racine-r2.crt -untrusted w1.crt -show_chain domaine.crt`, [/^domaine\.crt: OK$/m, /depth=2: .*Racine R2$/m]),
];
