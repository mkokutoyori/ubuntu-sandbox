## Lire dans le trafic chiffré : l'inspection SSL

Au chapitre 12, nous avons appris à filtrer le contenu. Il y a pourtant une ombre au tableau, et je vous avais promis d'y revenir. Aujourd'hui, plus de neuf pages web sur dix voyagent en **HTTPS**, donc chiffrées. Que vaut un filtre qui n'inspecte que ce que plus personne n'envoie ?

### La démonstration qui fait mal

Donnons un antivirus à nos agents. Pour l'essayer sans danger, il existe un fichier de test, **EICAR** : une simple ligne de texte, inoffensive, que tous les antivirus du monde ont convenu de reconnaître comme un virus. Le journal en ligne de notre laboratoire en héberge une copie, déguisée en `facture.txt`.

Si vous avez réimporté le laboratoire, le FortiGate a oublié qui est qui : le carnet des identités vit en mémoire, pas dans la configuration. Rosalie s'identifie donc à nouveau :

```console
root@pc-guichet:~# curl -sS -m 5 --data-urlencode "username=rosalie.menard" --data-urlencode "password=Guichet#2026" http://10.60.10.1:1000/fgtauth
<html><head><title>Firewall Authentication</title></head><body><h1>Authentication successful</h1><p>Welcome, rosalie.menard.</p></body></html>
```

Créons le profil antivirus et attachons-le à la politique des agents :

```fortios
FGT-CLV # config antivirus profile
FGT-CLV (profile) # edit "AV-Clairval"
new entry 'AV-Clairval' added
FGT-CLV (AV-Clairval) # set feature-set proxy
FGT-CLV (AV-Clairval) # config http
FGT-CLV (http) # set av-scan block
FGT-CLV (http) # end
FGT-CLV (AV-Clairval) # next
FGT-CLV (profile) # end
FGT-CLV # config firewall policy
FGT-CLV (policy) # edit 1
FGT-CLV (1) # set utm-status enable
FGT-CLV (1) # set inspection-mode proxy
FGT-CLV (1) # set av-profile "AV-Clairval"
FGT-CLV (1) # set ssl-ssh-profile "certificate-inspection"
FGT-CLV (1) # next
FGT-CLV (policy) # end
```

Nous passons cette fois la politique en mode **proxy** (chapitre 12) : le FortiGate reçoit la réponse en entier avant de la transmettre : pas un morceau du fichier n'atteint le poste avant le verdict. Premier essai, en HTTP :

```console
root@pc-guichet:~# curl -sS -m 5 http://actualites.example.com/facture.txt
<html><head><title>High Security Alert</title></head><body><h1>High Security Alert</h1><p>You are not permitted to download the file because it is infected with the virus "EICAR_TEST_FILE".</p></body></html>
```

Bravo ! Le virus est arrêté, et Rosalie sait pourquoi. Le même fichier, sur le même site, mais en HTTPS :

```console
root@pc-guichet:~# curl -sS -m 5 https://actualites.example.com/facture.txt
X5O!P%@AP[4\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*
```

Aïe. Le « virus » est arrivé intact sur le poste. Notre antivirus n'est pas en panne : il est **aveugle**. Entre le site et le navigateur, il n'a vu passer que du bruit.

::: remember
Un profil de sécurité ne protège que ce qu'il peut lire. Sur du trafic chiffré, sans inspection SSL, l'antivirus et le filtre de fichiers ne servent à rien.
:::

### Deux niveaux d'inspection

FortiOS propose deux façons de traiter HTTPS :

- **`certificate-inspection`**, que nous utilisons depuis le chapitre 12 : le FortiGate regarde l'**enveloppe**, c'est-à-dire le nom du site demandé et son certificat, présentés en clair au début de la conversation. C'est suffisant pour bloquer un site par son nom, pas pour voir un fichier.
- **`deep-inspection`**, l'inspection en profondeur : le FortiGate **ouvre** l'enveloppe.

Mais si HTTPS est bien conçu, ouvrir l'enveloppe devrait être impossible ! Comment fait-il ?

### L'interprète au milieu

Il ne casse pas le chiffrement : il **s'interpose**. Quand Rosalie demande le journal, le FortiGate se fait passer pour le journal auprès de Rosalie, et pour Rosalie auprès du journal. Il y a désormais deux conversations chiffrées, et entre les deux, dans la mémoire du pare-feu, le texte en clair.

<figure><img src="figures/inspection-ssl.svg" alt="Deux conversations chiffrées, et le contenu en clair entre les deux"/><figcaption>Deux conversations chiffrées, et le contenu en clair entre les deux</figcaption></figure>

Imaginez un interprète entre deux personnes qui ne parlent pas la même langue : chacune croit parler à l'autre, et l'interprète entend tout. Les spécialistes ont un nom pour cela : une attaque de l'**homme du milieu**. C'est bien la même technique ; la différence tient dans l'autorisation.

::: question
Mais le navigateur vérifie le certificat du site ! Il va bien voir que ce n'est pas le vrai ?
:::

Excellente remarque. Souvenez-vous du chapitre 16 : un certificat est une carte d'identité, et ce qui compte, c'est l'**autorité** qui l'a signée. Regardons la carte d'identité actuelle du journal :

```console
root@pc-guichet:~# curl -sSv -m 5 https://actualites.example.com/ 2>&1 | grep -E "subject:|issuer:|problem|<h1>"
*  subject: CN=actualites.example.com
*  issuer: CN=Autorite Publique de Test
<html><body><h1>Le Journal du Port</h1></body></html>
```

Émetteur (*issuer*) : `Autorite Publique de Test`, une autorité que nos postes connaissent. En inspection profonde, le FortiGate fabriquera à la volée un certificat au même nom, signé par **sa propre** autorité. Pour que tout se passe bien, deux conditions :

1. le FortiGate doit faire confiance à l'autorité **du site**, sinon il ne peut pas savoir s'il parle au vrai journal ;
2. le poste doit faire confiance à l'autorité **du FortiGate**, sinon il criera à l'imposture.

### Première condition : le FortiGate reconnaît le vrai site

Sur un vrai boîtier, les autorités publiques sont déjà connues. La nôtre est fictive, il faut l'importer. Nous utilisons le transfert TFTP déjà rencontré au chapitre 16 :

```console
root@sites:~# apt install -y tftpd-hpa
Reading package lists... Done
Building dependency tree... Done
Reading state information... Done
The following NEW packages will be installed:
  tftpd-hpa
0 upgraded, 1 newly installed, 0 to remove and 79 not upgraded.
Selecting previously unselected package tftpd-hpa.
Preparing to unpack .../tftpd-hpa_5.2+20150808-1ubuntu7_amd64.deb ...
Unpacking tftpd-hpa (5.2+20150808-1ubuntu7) ...
Setting up tftpd-hpa (5.2+20150808-1ubuntu7) ...
root@sites:~# cp /etc/ssl/ca/ca.crt /srv/tftp/autorite-publique.cer
```

```fortios
FGT-CLV # execute vpn certificate ca import tftp autorite-publique.cer 198.51.100.20
FGT-CLV # show vpn certificate ca
config vpn certificate ca
    edit "CA_Cert_1"
        set ca "-----BEGIN CERTIFICATE-----
MIIDKTCCAhGgAwIBAgIUAYgCrfo8QVimv+WlKAwol4SzfXYwDQYJKoZIhvcNAQEL
[... 16 lignes omises ...]
-----END CERTIFICATE-----
"
    next
end
```

L'autorité est enregistrée sous le nom `CA_Cert_1`.

### Activer l'inspection profonde

Nous créons **notre** profil, plutôt que de modifier ceux d'origine :

```fortios
FGT-CLV # config firewall ssl-ssh-profile
FGT-CLV (ssl-ssh-profile) # edit "INSPECTION-Clairval"
new entry 'INSPECTION-Clairval' added
FGT-CLV (INSPECTION-Clairval) # set comment "Dechiffrement du web des agents"
FGT-CLV (INSPECTION-Clairval) # set caname "Fortinet_CA_SSL"
FGT-CLV (INSPECTION-Clairval) # config https
FGT-CLV (https) # set ports 443
FGT-CLV (https) # set status deep-inspection
FGT-CLV (https) # end
FGT-CLV (INSPECTION-Clairval) # next
FGT-CLV (ssl-ssh-profile) # end
FGT-CLV # config firewall policy
FGT-CLV (policy) # edit 1
FGT-CLV (1) # set ssl-ssh-profile "INSPECTION-Clairval"
FGT-CLV (1) # next
FGT-CLV (policy) # end
```

`caname "Fortinet_CA_SSL"` désigne l'autorité du FortiGate qui signera les certificats fabriqués. Rosalie retourne sur son journal :

```console
root@pc-guichet:~# curl -sS -m 5 https://actualites.example.com/
curl: (60) SSL certificate problem: unable to get local issuer certificate
More details here: https://curl.se/docs/sslcerts.html

curl failed to verify the legitimacy of the server and therefore could not
establish a secure connection to it. To learn more about this situation and
how to fix it, please visit the web page mentioned above.
```

Le poste refuse de continuer : `unable to get local issuer certificate`, « je ne connais pas l'autorité qui a signé ce certificat ». Dans un navigateur, ce serait la fameuse page rouge.

::: warning
Notez bien ce comportement, c'est le but du système : **le poste a détecté qu'on s'interposait**. N'apprenez jamais à vos utilisateurs à cliquer sur « continuer quand même ». Le jour où l'homme du milieu ne sera pas votre pare-feu, ils cliqueront aussi.
:::

### Seconde condition : le poste reconnaît le FortiGate

Il faut installer l'autorité du FortiGate sur les postes. Préparons `PC-GUICHET` à recevoir un fichier :

```console
root@pc-guichet:~# apt install -y tftpd-hpa
[... 8 lignes omises ...]
Unpacking tftpd-hpa (5.2+20150808-1ubuntu7) ...
Setting up tftpd-hpa (5.2+20150808-1ubuntu7) ...
root@pc-guichet:~# sed -i 's/--secure/--secure --create/' /etc/default/tftpd-hpa
root@pc-guichet:~# systemctl restart tftpd-hpa
root@pc-guichet:~# chmod 777 /srv/tftp
```

Exportons le certificat de l'autorité. Seulement le certificat, jamais la clé privée :

```fortios
FGT-CLV # execute vpn certificate local export tftp Fortinet_CA_SSL cer fortinet-ca.cer 10.60.10.10
```

Et installons-le dans le magasin de confiance du poste :

```console
root@pc-guichet:~# openssl x509 -in /srv/tftp/fortinet-ca.cer -noout -subject
subject=C = US, ST = California, L = Sunnyvale, O = Fortinet, OU = Certificate Authority, CN = FortiGate CA
root@pc-guichet:~# cp /srv/tftp/fortinet-ca.cer /usr/local/share/ca-certificates/fortinet-ca.crt
root@pc-guichet:~# update-ca-certificates
Updating certificates in /etc/ssl/certs...
1 added, 0 removed; done.
Running hooks in /etc/ca-certificates/update.d...
done.
rehash: warning: skipping duplicate certificate in ca-certificates.crt
```

::: info
Sur un parc Windows, personne ne passe de poste en poste : une **stratégie de groupe** distribue ce certificat à toutes les machines du domaine en une fois.
:::

Nouvel essai :

```console
root@pc-guichet:~# curl -sSv -m 5 https://actualites.example.com/ 2>&1 | grep -E "subject:|issuer:|problem|<h1>"
*  subject: CN=actualites.example.com
*  issuer: C=US,ST=California,L=Sunnyvale,O=Fortinet,OU=Certificate Authority,CN=FortiGate CA
<html><body><h1>Le Journal du Port</h1></body></html>
```

Plus d'alerte. Mais lisez la ligne `issuer` : le journal est maintenant signé `FortiGate CA`. C'est la **signature visible** d'une inspection SSL. Retenez l'astuce : pour savoir si votre propre navigation est inspectée, il suffit d'afficher le certificat d'un site connu.

Et notre virus ?

```console
root@pc-guichet:~# curl -sS -m 5 https://actualites.example.com/facture.txt
<html><head><title>High Security Alert</title></head><body><h1>High Security Alert</h1><p>You are not permitted to download the file because it is infected with the virus "EICAR_TEST_FILE".</p></body></html>
```

Arrêté, en HTTPS. Les journaux le confirment :

```fortios
FGT-CLV # execute log filter reset
FGT-CLV # execute log filter category 2
FGT-CLV # execute log display
2 logs found.
2 logs returned.
100.0% of logs has been searched.

1: date=2026-12-23 time=06:12:15 eventtime=1798002735918760700 logid="0211008192" type="utm" subtype="virus" level="warning" vd="root" devname="FGT-CLV" devid="FGVMEV0025209356" eventtype="infected" policyid=1 sessionid=1 srcip=10.60.10.10 srcport=40138 srcintf="VLAN-GUICHET" dstip=198.51.100.20 dstport=80 dstintf="wan1" proto=6 service="HTTP" profile="AV-Clairval" action="blocked" direction="incoming" virus="EICAR_TEST_FILE" viruscat="Virus" dtype="av-engine" msg="File is infected."
2: date=2026-12-23 time=06:12:15 eventtime=1798002735921419000 logid="0211008192" type="utm" subtype="virus" level="warning" vd="root" devname="FGT-CLV" devid="FGVMEV0025209356" eventtype="infected" policyid=1 sessionid=6 srcip=10.60.10.10 srcport=36916 srcintf="VLAN-GUICHET" dstip=198.51.100.20 dstport=443 dstintf="wan1" proto=6 service="HTTPS" profile="AV-Clairval" action="blocked" direction="incoming" virus="EICAR_TEST_FILE" viruscat="Virus" dtype="av-engine" msg="File is infected."
```

Deux lignes pour le même virus : la première fois en `service="HTTP"`, la seconde en `service="HTTPS"`, avec le poste, le site, le profil et le verdict.

### La ligne rouge : ce qu'on ne déchiffre pas

Nous avons maintenant un pouvoir considérable. Regardez ce que voit le FortiGate quand Rosalie consulte, à sa pause, son compte personnel :

```console
root@pc-guichet:~# curl -sSv -m 5 https://banque.example.net/ 2>&1 | grep -E "subject:|issuer:|problem|<h1>"
*  subject: CN=banque.example.net
*  issuer: C=US,ST=California,L=Sunnyvale,O=Fortinet,OU=Certificate Authority,CN=FortiGate CA
<html><body><h1>Banque en ligne - espace client</h1></body></html>
```

`issuer: … FortiGate CA`. Son mot de passe bancaire, son solde, ses virements sont passés **en clair** dans la mémoire de notre pare-feu. Nous n'avons aucune raison de voir cela, et dans la plupart des pays, aucun droit.

On exclut donc certaines destinations du déchiffrement :

```fortios
FGT-CLV # config firewall address
FGT-CLV (address) # edit "BANQUE-EN-LIGNE"
new entry 'BANQUE-EN-LIGNE' added
FGT-CLV (BANQUE-EN-LIGNE) # set subnet 198.51.100.30 255.255.255.255
FGT-CLV (BANQUE-EN-LIGNE) # next
FGT-CLV (address) # end
FGT-CLV # config firewall ssl-ssh-profile
FGT-CLV (ssl-ssh-profile) # edit "INSPECTION-Clairval"
FGT-CLV (INSPECTION-Clairval) # config ssl-exempt
FGT-CLV (ssl-exempt) # edit 1
new entry '1' added
FGT-CLV (1) # set type address
FGT-CLV (1) # set address "BANQUE-EN-LIGNE"
FGT-CLV (1) # next
FGT-CLV (ssl-exempt) # end
FGT-CLV (INSPECTION-Clairval) # next
FGT-CLV (ssl-ssh-profile) # end
FGT-CLV # show firewall ssl-ssh-profile INSPECTION-Clairval
config firewall ssl-ssh-profile
    edit "INSPECTION-Clairval"
        set comment "Dechiffrement du web des agents"
        set caname "Fortinet_CA_SSL"
        config ssl-exempt
            edit 1
                set type address
                set address "BANQUE-EN-LIGNE"
            next
        end
        config https
            set ports 443
            set status deep-inspection
        end
    next
end
```

```console
root@pc-guichet:~# curl -sSv -m 5 https://banque.example.net/ 2>&1 | grep -E "subject:|issuer:|problem|<h1>"
*  subject: CN=banque.example.net
*  issuer: CN=Autorite Publique de Test
<html><body><h1>Banque en ligne - espace client</h1></body></html>
```

L'émetteur est redevenu l'autorité d'origine : la conversation avec la banque traverse le pare-feu sans être ouverte. Vérifions, comme toujours, que nous n'avons pas tout désactivé au passage :

```console
root@pc-guichet:~# curl -sSv -m 5 https://actualites.example.com/ 2>&1 | grep -E "subject:|issuer:|problem|<h1>"
*  subject: CN=actualites.example.com
*  issuer: C=US,ST=California,L=Sunnyvale,O=Fortinet,OU=Certificate Authority,CN=FortiGate CA
<html><body><h1>Le Journal du Port</h1></body></html>
```

Le journal, lui, est toujours inspecté.

Sur un vrai boîtier, l'exemption se fait plutôt par **catégorie** FortiGuard, sans avoir à lister toutes les banques du monde. Les familles à exclure presque partout sont la banque et la santé. On y ajoute les applications qui embarquent leur propre certificat et refusent tout autre (mises à jour de systèmes, certaines applications mobiles) : le déchiffrement les casse, tout simplement.

::: audit
L'inspection SSL se contrôle sur cinq points :

1. une **décision écrite** de la direction, et l'information des employés ;
2. une **liste d'exemptions** comprenant au moins banque et santé ;
3. la **clé privée** de l'autorité : qui y a accès ? Qui la possède peut se faire passer pour n'importe quel site auprès de tous les postes de l'entreprise ;
4. le sort des certificats **invalides** : un site dont le certificat est périmé ou inconnu doit rester signalé à l'utilisateur, sinon l'inspection *affaiblit* la sécurité ;
5. les **journaux** : le contenu déchiffré ne doit pas s'y retrouver.
:::

### Exercices

1. Un utilisateur vous appelle : depuis ce matin, tous les sites lui affichent une alerte de certificat, sauf celui de sa banque. Que s'est-il passé ?
2. Pourquoi n'exporte-t-on jamais la clé privée de `Fortinet_CA_SSL` pour « faciliter » l'installation sur les postes ?
3. L'inspection est active, mais la borne des visiteurs télécharge toujours `facture.txt` en HTTPS. Pourquoi ? Faut-il y remédier de la même façon ?

::: summary
- Sans inspection SSL, les profils de contenu sont **aveugles** au trafic HTTPS.
- `certificate-inspection` lit le nom du site ; `deep-inspection` **s'interpose** et lit le contenu.
- L'inspection profonde exige que le FortiGate connaisse l'autorité des sites, **et** que les postes connaissent celle du FortiGate.
- L'émetteur du certificat (*issuer*) révèle une inspection en cours.
- On **exempte** la banque, la santé et ce que la loi protège ; on écrit la décision et on informe les employés.
:::
