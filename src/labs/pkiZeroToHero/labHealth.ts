import type { TutorialStep } from '@/labs/tutorial/engine';
import { COMBELUNE } from './plan';
import { administrator, dotted, ios, linux, linuxAs, powershell } from './steps/builders';

const RECEIVED = /2 packets transmitted, 2 received, 0% packet loss/;
const { router: r, servers: s } = COMBELUNE;

const health = (lab: string, steps: readonly TutorialStep[]): readonly TutorialStep[] => steps.map((step) => ({ ...step, id: `${lab}:${step.id}` }));

const plumbing: readonly TutorialStep[] = [
  ios('routeur', 'R-COMBELUNE', 'enable\nshow ip interface brief', [
    new RegExp(`GigabitEthernet0/0\\s+${dotted(r.offices)}\\s+YES manual up\\s+up`),
    new RegExp(`GigabitEthernet0/1\\s+${dotted(r.servers)}\\s+YES manual up\\s+up`),
    new RegExp(`GigabitEthernet0/2\\s+${dotted(r.internet)}\\s+YES manual up\\s+up`),
  ]),
  linux('bureaux-vers-serveurs', 'PC-ADMIN', 'ping -c 2 srv-ac', [RECEIVED]),
  linux('admin-chez-les-serveurs', 'PC-ADMIN', 'ssh root@srv-ac hostname\nssh root@srv-web hostname', [/^srv-ac\nsrv-web$/m]),
  linux('client-vers-boutique', 'PC-CLIENT', 'ping -c 2 boutique.combelune.example', [RECEIVED]),
  linux('faussaire-vers-serveurs', 'PC-FAUSSAIRE', `ping -c 2 ${s.web}`, [RECEIVED]),
  powershell('bureau-windows', 'PC-BLANCHE', 'Test-Connection srv-web -Count 2', [/Success/], { forbids: [/TimedOut|DestinationHostUnreachable/] }),
  powershell('serveur-windows', 'SRV-DOMAINE', 'Test-Connection srv-ac -Count 2', [/Success/], { forbids: [/TimedOut|DestinationHostUnreachable/] }),
  ios('alpage', 'R-ALPAGE', 'enable\nping 192.168.60.10', [/!!!!/]),
  linux('racine-hors-ligne', 'AC-RACINE', 'ping -c 1 192.168.60.10', [/unreachable/i], { forbids: [/1 received/] }),
];

const departure: readonly TutorialStep[] = [
  ...plumbing,
  linux('site', 'PC-CLIENT', 'curl -s http://boutique.combelune.example/', [/Fruitiere de Combelune - la boutique/]),
  linux('pas-encore-de-https', 'PC-CLIENT', 'curl -s -o /dev/null -w "%{exitcode}" https://boutique.combelune.example/', [/^7$/m]),
];

const authorityInService: readonly TutorialStep[] = [
  ...plumbing,
  linux('racine', 'AC-RACINE', 'cd /root/racine\nopenssl x509 -in racine.crt -noout -subject\ngrep -c ^V index.txt', [/Combelune Racine R1/, /^1$/m]),
  linux('emettrice', 'SRV-AC', 'cd /root/emettrice\nopenssl verify emettrice.crt boutique.crt chef.crt\nopenssl verify -untrusted emettrice.crt boutique.crt', [/^emettrice\.crt: OK$/m, /error boutique\.crt: verification failed/, /^boutique\.crt: OK$/m]),
  linux('vitrine', 'PC-CLIENT', 'curl -s http://pki.combelune.example/emettrice-e1.crl | openssl crl -inform DER -noout -issuer', [/Combelune Emettrice E1/]),
  powershell('magasin-windows', 'PC-BLANCHE', "(Get-ChildItem Cert:\\LocalMachine\\Root | Where-Object Subject -match 'Combelune').Subject", [/CN=Combelune Racine R1/]),
];

const shopOverTls: readonly TutorialStep[] = [
  ...authorityInService,
  linux('boutique-https', 'PC-CLIENT', 'curl -s https://boutique.combelune.example/', [/Fruitiere de Combelune - la boutique/]),
  linux('panneau', 'PC-CLIENT', 'curl -s -o /dev/null -w "%{http_code}" http://boutique.combelune.example/', [/^301$/m]),
  linux('faussaire-refuse', 'PC-CLIENT', 'curl -sS --resolve boutique.combelune.example:443:203.0.113.66 https://boutique.combelune.example/', [/self-signed certificate/]),
  linux('carte', 'PC-ADMIN', 'cd /root/atelier\ncurl -s --cert anselme-tls.crt --key anselme-tls.key https://artisans.combelune.example/', [/Bonjour CN=Anselme Vuillet/]),
  linux('sans-carte', 'PC-ADMIN', 'curl -s https://artisans.combelune.example/', [/No required SSL certificate was sent/]),
];

const revocationInForce: readonly TutorialStep[] = [
  ...shopOverTls,
  linux('petit-chef-raye', 'PC-ADMIN', 'cd /root/atelier\nopenssl ocsp -issuer emettrice.crt -cert chef.crt -url http://ocsp.combelune.example/', [/Response verify OK/, /chef\.crt: revoked/]),
  linux('agrafe', 'PC-CLIENT', 'curl -s --cert-status https://boutique.combelune.example/', [/Fruitiere de Combelune - la boutique/]),
  linux('voleur-dehors', 'PC-FAUSSAIRE', 'curl -s -k --cert-type P12 --cert /root/butin.p12:Cuivre-et-epicea-1904 https://artisans.combelune.example/', [/The SSL certificate error/]),
  linux('publication', 'SRV-AC', 'publier-crl', [/crlNumber=/, /nextUpdate=/]),
];

const newTradesInForce: readonly TutorialStep[] = [
  ...revocationInForce.filter(({ id }) => id !== 'alpage' && id !== 'racine'),
  linux('racine-et-ses-trois-filles', 'AC-RACINE', 'grep -c ^V /root/racine/index.txt\nopenssl x509 -in /root/racine2/racine.crt -noout -subject', [/^3$/m, /Combelune Racine R2/]),
  ios('alpage-internet', 'R-ALPAGE', 'enable\nping 203.0.113.1', [/!!!!/]),
  linux('nouvelle-racine', 'SRV-AC', 'cd /root/releve\nopenssl verify -no-CApath -CAfile racine-r2.crt -untrusted e1-par-r2.crt ../emettrice/boutique.crt', [/boutique\.crt: OK/]),
  linux('horodatage', 'PC-ADMIN', 'cd /root/atelier\nopenssl ts -verify -data recette.txt -in recette.tsr -CApath /etc/ssl/certs -untrusted emettrice.crt 2> /dev/null', [/Verification: OK/]),
  linuxAs('ines', 'badge-ssh-perime', 'PC-ADMIN', 'ssh -o StrictHostKeyChecking=yes -o BatchMode=yes ines@srv-web.combelune.example whoami', [/Permission denied/], { forbids: [/Host key verification failed/] }),
  ios('certificat-du-routeur', 'R-COMBELUNE', 'show crypto pki certificates COMBELUNE verbose', [/r-combelune\.combelune\.example/]),
  linux('chalet-vole-refuse', 'PC-ADMIN', 'ping -c 2 192.168.70.1', [/100% packet loss/]),
];

const windowsAuthorityInForce: readonly TutorialStep[] = [
  ...newTradesInForce,
  administrator('autorite-windows', 'SRV-DOMAINE', 'Get-Service CertSvc\nGet-CATemplate | Format-Table Name\nGet-ADDomain | Format-List DNSRoot', [/Running\s+CertSvc/, /WebServer/, /ad\.combelune\.example/]),
  administrator('certificat-windows', 'SRV-DOMAINE', 'Get-ChildItem Cert:\\LocalMachine\\My | Format-List Issuer, HasPrivateKey\ncertreq -retrieve 1 C:\\sante.cer', [/CN=Combelune Windows W1/, /HasPrivateKey : True/, /retrieved\(Issued\)/]),
];

const renewedByItself: readonly TutorialStep[] = [
  ...windowsAuthorityInForce,
  linux('robot', 'SRV-WEB', 'renouveler boutique', [/^boutique : notAfter=/m]),
  linux('defi-refuse', 'SRV-WEB', 'ssh -o BatchMode=yes root@srv-ac.combelune.example defi www.ailleurs.example; echo "code $?"', [/code [1-9]/]),
  linux('minuterie', 'SRV-WEB', 'cat /etc/cron.d/renouveler', [/renouveler boutique/]),
];

const authorityReplaced: readonly TutorialStep[] = [
  ...plumbing.filter(({ id }) => id !== 'alpage'),
  linux('site', 'PC-CLIENT', 'openssl s_client -connect boutique.combelune.example:443 -servername boutique.combelune.example < /dev/null 2> /dev/null | openssl x509 -noout -issuer', [/Combelune Emettrice E2/]),
  linux('carte', 'PC-ADMIN', 'cd /root/atelier\ncurl -s --cert anselme-tls.crt --key anselme-tls.key https://artisans.combelune.example/', [/Bonjour CN=Anselme Vuillet/]),
  linux('ancienne-emettrice', 'SRV-AC', 'cd /root/emettrice2\nopenssl verify -CAfile racine.crt -crl_check -CRLfile racine.crl emettrice.crt\nopenssl verify -CAfile racine.crt -crl_check -CRLfile racine.crl ../emettrice/emettrice.crt', [/^emettrice\.crt: OK$/m, /certificate revoked/]),
  linux('repondeur', 'SRV-AC', 'systemctl is-active ocsp-e2\npublier-crl', [/^active$/m, /nextUpdate=/]),
  linux('robot', 'SRV-WEB', 'renouveler boutique', [/^boutique : notAfter=/m]),
  linux('fausse-boutique', 'PC-CLIENT', 'cd /root/achats\ncurl -sS --resolve boutique.combelune.example:443:203.0.113.66 --crlfile listes.pem https://boutique.combelune.example/', [/certificate revoked/]),
  administrator('interdite', 'PC-BLANCHE', 'curl.exe -sS --resolve boutique.combelune.example:443:203.0.113.66 https://boutique.combelune.example/\ncurl.exe -s https://boutique.combelune.example/', [/curl: \(60\)/, /la boutique/], { forbids: [/Payez ici/] }),
];

export const LAB_HEALTH: Readonly<Record<string, readonly TutorialStep[]>> = {
  '00-fruitiere.json': health('00', departure),
  '16-confiance.json': health('16', authorityInService),
  '22-boutique-en-https.json': health('22', shopOverTls),
  '26-cle-volee.json': health('26', revocationInForce),
  '33-routeurs.json': health('33', newTradesInForce),
  '34-autorite-windows.json': health('34', windowsAuthorityInForce),
  '37-renouvellement.json': health('37', renewedByItself),
  '43-nouvelle-emettrice.json': health('43', authorityReplaced),
};
