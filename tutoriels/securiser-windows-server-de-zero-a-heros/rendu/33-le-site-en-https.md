## Le site que tout le monde peut lire

Julien a eu une bonne idée. Au lieu d'appeler l'accueil pour savoir qui a rendez-vous avec qui, chacun ouvrirait une page : l'**agenda** du cabinet. Il a même pensé au mot de passe. « Comme ça c'est sécurisé », dit-il.

C'est une bonne idée. C'est même une excellente occasion de vérifier ce que ce mot de passe devient entre le poste et le serveur.

### Ouvrir le guichet

Le serveur web de Windows s'appelle **IIS** (*Internet Information Services*). Nous ajoutons avec lui l'authentification `Basic`, la plus ancienne et la plus simple : le navigateur demande un nom et un mot de passe.

```powershell
PS C:\Users\Administrator> Install-WindowsFeature Web-Server,Web-Basic-Auth -IncludeManagementTools
Success Restart Needed Exit Code      Feature Result
------- -------------- ---------      --------------
True    No             Success        {Web Server (IIS)}
PS C:\Users\Administrator> Get-Website
Name             ID State   Physical Path                 Bindings
----             -- -----   -------------                 --------
Default Web Site 1  Started C:\inetpub\wwwroot            http *:80:
```

Un site est livré d'office, `Default Web Site`. Il ne sert qu'à dire « ça marche ». Le chapitre 20 nous a appris quoi faire de ce qui ne sert à rien :

```powershell
PS C:\Users\Administrator> Remove-Website "Default Web Site"
PS C:\Users\Administrator> New-Item -ItemType Directory C:\Agenda | Out-Null
PS C:\Users\Administrator> Set-Content C:\Agenda\index.html "<h1>Agenda</h1><p>10 h : controle fiscal de M. Dubois</p>"
PS C:\Users\Administrator> New-Website -Name Agenda -PhysicalPath C:\Agenda -Port 80
Name   ID State   Physical Path                 Bindings
----   -- -----   -------------                 --------
Agenda 1  Started C:\Agenda                     http *:80:
```

Lisez la dernière colonne, `Bindings`. Une **liaison** dit par où l'on entre dans le site : un protocole, une adresse, un port. `http *:80:` se lit « en HTTP, par toutes les adresses du serveur, sur le port 80 ».

Puis le mot de passe de Julien : on éteint l'accès anonyme, on allume `Basic`. Et l'on ouvre le pare-feu, aux bureaux seulement :

```powershell
PS C:\Users\Administrator> Set-WebConfigurationProperty -Filter /system.webServer/security/authentication/anonymousAuthentication -Name enabled -Value False -PSPath 'IIS:\Sites\Agenda'
PS C:\Users\Administrator> Set-WebConfigurationProperty -Filter /system.webServer/security/authentication/basicAuthentication -Name enabled -Value True -PSPath 'IIS:\Sites\Agenda'
PS C:\Users\Administrator> $cabinet = '192.168.10.0/24','192.168.20.0/24'
PS C:\Users\Administrator> New-NetFirewallRule -Name Arpege-Web -DisplayName "Agenda du cabinet" -Direction Inbound -Protocol TCP -LocalPort 80,443 -RemoteAddress $cabinet -Action Allow | Out-Null
PS C:\Users\Administrator> curl.exe -s -o NUL -w "%{http_code}" http://localhost/
401
```

`401` : « qui êtes-vous ? ». La page n'est donnée qu'à ceux qui répondent. Julien est ravi. (Demandez toujours ce numéro à `curl` avec `-w` quand vous testez un site : il dit en trois chiffres ce que la page dit en trois phrases.)

### Écouter à la porte

Installons-nous sur `PC-ADMIN`, et demandons la page avec un **faux** mot de passe (jamais le vrai dans une démonstration). Nous serons refusés, `401`, et c'est sans importance : ce qui nous intéresse, c'est ce qui voyage. L'option `-v` de `curl` montre tout ce qui part sur le câble :

```powershell
PS C:\Users\User> curl.exe -v -u julien:Bidon-2024 http://srv-arpege.arpege.lan/
<html><body><h2>401 - Unauthorized: Access is denied due to invalid credentials.</h2><h3>You do not have permission to view this directory or page using the credentials that you supplied.</h3></body></html>
*   Trying 192.168.20.10:80...
* Connected to srv-arpege.arpege.lan (192.168.20.10) port 80
> GET / HTTP/1.1
> Host: srv-arpege.arpege.lan
> Authorization: Basic anVsaWVuOkJpZG9uLTIwMjQ=
> User-Agent: curl/8.5.0
> Accept: */*
>
< HTTP/1.1 401 Unauthorized
< Server: Microsoft-IIS/10.0
< Content-Type: text/html
< WWW-Authenticate: Basic realm="srv-arpege.arpege.lan"
< Content-Length: 206
<
* Connection #0 to host srv-arpege.arpege.lan left intact
```

La ligne qui compte commence par `> Authorization: Basic`. Derrière, une suite de lettres sans queue ni tête. Chiffrée ?

```powershell
PS C:\Users\User> [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('anVsaWVuOkJpZG9uLTIwMjQ='))
julien:Bidon-2024
```

Non. C'est du **base64**, une façon d'écrire des octets avec des lettres. Cela se lit à l'envers aussi facilement qu'un mot dans un miroir. Quiconque voit passer ces paquets, sur le Wi-Fi, sur un commutateur mal réglé, sur un routeur piraté, a le mot de passe. Et avec lui le compte Windows, puisque c'est le même.

::: question
**Il suffirait donc de chiffrer le mot de passe avant de l'envoyer ?**

Non, pour deux raisons. D'abord, la page elle-même voyage en clair : « contrôle fiscal de M. Dubois » n'a pas besoin de mot de passe pour intéresser quelqu'un. Ensuite, rien ne prouve que la machine qui répond est bien notre serveur. Un menteur bien placé peut répondre à sa place, et recevoir le mot de passe, chiffré ou non, puisque c'est à lui qu'on l'envoie.
:::

Il nous faut donc deux choses : une conversation que personne ne peut lire, et la preuve de l'identité du serveur. C'est exactement ce que fait **TLS**, et HTTPS n'est rien d'autre que HTTP dans un tuyau TLS.

### Une carte d'identité pour le serveur

La preuve d'identité, c'est le **certificat**. Il contient un nom, une date de fin, et une clé **publique**. La clé **privée** qui va avec ne quitte jamais le serveur : c'est elle qui prouve qu'il est bien le titulaire de la carte, et pas quelqu'un qui en a trouvé une photocopie.

Le nom doit être **exactement** celui que les gens tapent. Chez nous, `srv-arpege.arpege.lan` :

```powershell
PS C:\Users\Administrator> $cert = New-SelfSignedCertificate -DnsName srv-arpege.arpege.lan -CertStoreLocation Cert:\LocalMachine\My
PS C:\Users\Administrator> $cert | Format-List Subject,Issuer,NotBefore,NotAfter,Thumbprint,HasPrivateKey
Subject       : CN=srv-arpege.arpege.lan
Issuer        : CN=srv-arpege.arpege.lan
NotBefore     : 1/13/2027 8:58:08 AM
NotAfter      : 1/13/2028 8:58:08 AM
Thumbprint    : AE290A823933F84EC73BA13BE2F4068E1A1475EA
HasPrivateKey : True
```

`Subject` : à qui appartient la carte. `Issuer` : qui l'a signée. Les deux sont identiques. Ce certificat est **auto-signé** : le serveur a rédigé lui-même sa carte d'identité, et l'a tamponnée. Un douanier apprécierait moyennement. Nous réglerons ce point dans un instant.

::: info
Sur Internet, c'est une **autorité de certification** qui signe, et les navigateurs connaissent déjà les principales. Let's Encrypt le fait gratuitement, mais pour un nom qui existe sur Internet. `arpege.lan` n'existe que chez nous : aucune autorité ne peut le vérifier. Une entreprise de cent personnes installerait sa propre autorité dans le domaine, avec le rôle AD CS. Pour un seul site et deux postes, un certificat auto-signé et bien distribué suffit.
:::

### Une seconde entrée

Ajoutons au site une liaison `https`, sur le port 443 :

```powershell
PS C:\Users\Administrator> New-WebBinding -Name Agenda -Protocol https -Port 443
PS C:\Users\Administrator> Get-WebBinding -Name Agenda
protocol bindingInformation
-------- ------------------
http     *:80:
https    *:443:
PS C:\Users\Administrator> curl.exe -k https://localhost/
curl: (35) OpenSSL SSL_connect: Connection reset by peer in connection to localhost:443
```

`Connection reset by peer` : « l'autre a raccroché ». La liaison existe, le port est ouvert, et pourtant la conversation s'arrête net. C'est une panne classique : la porte est posée, mais personne n'a donné sa carte au portier. Il faut **attacher** le certificat à la liaison, en le désignant par son empreinte (`Thumbprint`) :

```powershell
PS C:\Users\Administrator> $liaison = Get-WebBinding -Name Agenda -Protocol https
PS C:\Users\Administrator> $liaison.AddSslCertificate($cert.Thumbprint, "My")
PS C:\Users\Administrator> netsh http show sslcert
SSL Certificate bindings:
-----------------------------------------
    IP:port                 : 0.0.0.0:443
    Certificate Hash        : ae290a823933f84ec73ba13be2f4068e1a1475ea
    Application ID          : {4dc3e181-e14b-4a21-b022-59fc669b0914}
PS C:\Users\Administrator> curl.exe -k -s -o NUL -w "%{http_code}" https://localhost/
401
```

`401`, en HTTPS. Le site répond, à travers TLS, et `netsh` confirme quelle empreinte est servie sur quel port. Le `-k` de `curl` veut dire « ne vérifie rien » ; nous venons de l'utiliser une fois, pour savoir si la porte s'ouvre. Voyons ce qui se passe quand on ne triche pas.

### La méfiance est une qualité

Depuis `PC-ADMIN` :

```powershell
PS C:\Users\Administrator> curl.exe https://srv-arpege.arpege.lan/
curl: (60) SSL certificate problem: self-signed certificate
More details here: https://curl.se/docs/sslcerts.html

curl failed to verify the legitimacy of the server and therefore could not
establish a secure connection to it. To learn more about this situation and
how to fix it, please visit the web page mentioned above.
```

`self-signed certificate`. Le poste a reçu la carte, l'a trouvée bien écrite, et ne connaît pas le signataire. C'est ce que votre navigateur traduit par une grande page rouge. Il ne dit pas que le serveur est un pirate. Il dit : **je ne peux pas savoir**.

::: warning
La plus mauvaise réponse est « cliquez sur *Continuer quand même*, c'est normal chez nous ». Le jour où un menteur se glissera au milieu, l'écran sera **le même**, et tout le monde aura appris à cliquer. Un avertissement que l'on ignore tous les jours ne protège plus de rien.
:::

La bonne réponse : donner aux postes, **une fois**, et par un chemin sûr, la photo de la carte. On exporte le certificat depuis le serveur. Sans la clé privée, bien sûr :

```powershell
PS C:\Users\Administrator> Export-Certificate -Cert $cert -FilePath C:\Users\adm-tech\agenda.cer | Out-Null
PS C:\Users\Administrator> Get-Content C:\Users\adm-tech\agenda.cer
-----BEGIN CERTIFICATE-----
MIICCDCCAXGgAwIBAgICUAMwDQYJKoZIhvcNAQELBQAwIDEeMBwGA1UEAwwVc3J2
LWFycGVnZS5hcnBlZ2UubGFuMB4XDTI3MDExMzA4NTgwOFoXDTI4MDExMzA4NTgw
OFowIDEeMBwGA1UEAwwVc3J2LWFycGVnZS5hcnBlZ2UubGFuMIGfMA0GCSqGSIb3
DQEBAQUAA4GNADCBiQKBgQC+rsLG5jBc4m2ov5Im8q6k5h+61y6cpSrGKDtxpFNr
a3+uSThZ8N+AVmf6bs3iRJa33nfA1hSCZw+yBlCWD23IF7gHEcR0PzgsB8Sv37bX
Z8I9oxFK814Xh/NIiJbceAl/CPPUa/gEeiM9uqXrBzqZRhdIor7C2wc7rrWtYkre
hQIDAQABo1EwTzAJBgNVHRMEAjAAMAsGA1UdDwQEAwIFoDATBgNVHSUEDDAKBggr
BgEFBQcDATAgBgNVHREEGTAXghVzcnYtYXJwZWdlLmFycGVnZS5sYW4wDQYJKoZI
hvcNAQELBQADgYEAKZM4HjE9G1nj7ViA/Tw/sgtGlr+QrJ3VGo49wUT6yB+wueer
6xGUenxQftKEWsfYZQocKZnmHpFLIorL7ulCBQqgkB9ukEXQZXIq/5aPPJOs4UIq
LhtM8OxBlBQfJvDcShgXLSkjWoYlRzPJf8j6/kTFghFFZnIbc+G6CJ6Ou5g=
-----END CERTIFICATE-----
```

`BEGIN CERTIFICATE`, et rien d'autre. S'il était écrit `PRIVATE KEY` quelque part, il faudrait tout arrêter. Reste à le transporter. Nous avons déjà un chemin sûr : la session chiffrée du chapitre 14, en `adm-tech`. Sur `PC-ADMIN`, on va chercher le fichier par là, puis on le range parmi les autorités de confiance :

```powershell
PS C:\Users\Administrator> $serveur = New-PSSession -ComputerName SRV-ARPEGE -UseSSL -Credential SRV-ARPEGE\adm-tech
PowerShell credential request
Enter your credentials.
Password for user SRV-ARPEGE\adm-tech:
PS C:\Users\Administrator> Copy-Item -FromSession $serveur C:\Users\adm-tech\agenda.cer $HOME\agenda.cer
PS C:\Users\Administrator> Remove-PSSession $serveur
PS C:\Users\Administrator> Import-Certificate -FilePath $HOME\agenda.cer -CertStoreLocation Cert:\LocalMachine\Root
   PSParentPath: Microsoft.PowerShell.Security\Certificate::LocalMachine\Root

Thumbprint                                Subject              EnhancedKeyUsageList
----------                                -------              --------------------
AE290A823933F84EC73BA13BE2F4068E1A1475EA  CN=srv-arpege.arpeg… Server Authentication
PS C:\Users\Administrator> curl.exe -s -o NUL -w "%{http_code} %{ssl_verify_result}" https://srv-arpege.arpege.lan/
401 0
```

`401` : on nous demande qui nous sommes, comme prévu. Et le `0` est le plus beau : c'est le résultat de la vérification, « aucune erreur ». Essayons maintenant par l'adresse :

```powershell
PS C:\Users\Administrator> curl.exe https://192.168.20.10/
curl: (60) SSL: no alternative certificate subject name matches target host name '192.168.20.10'
More details here: https://curl.se/docs/sslcerts.html

curl failed to verify the legitimacy of the server and therefore could not
establish a secure connection to it. To learn more about this situation and
how to fix it, please visit the web page mentioned above.
```

Le même serveur est refusé : `192.168.20.10` n'est pas écrit sur la carte. Les postes ont confiance dans **ce nom**, pas dans tout ce qui répond au bout du câble.

::: info
Sur vingt postes, on ne passe pas de bureau en bureau : une GPO distribue le certificat, dans *Computer Configuration*, *Public Key Policies*, *Trusted Root Certification Authorities*. Vous connaissez la mécanique depuis le chapitre 29.
:::

### Ce que voit maintenant un curieux

Refaisons l'expérience du début, en HTTPS :

```powershell
PS C:\Users\Administrator> curl.exe -v -u julien:Bidon-2024 https://srv-arpege.arpege.lan/
<html><body><h2>401 - Unauthorized: Access is denied due to invalid credentials.</h2><h3>You do not have permission to view this directory or page using the credentials that you supplied.</h3></body></html>
*   Trying 192.168.20.10:443...
* Connected to srv-arpege.arpege.lan (192.168.20.10) port 443
* TLSv1.3 (OUT), TLS handshake, Client hello (1):
* TLSv1.3 (IN), TLS handshake, Server hello (2):
* TLSv1.3 (IN), TLS handshake, Encrypted Extensions (8):
* TLSv1.3 (IN), TLS handshake, Certificate (11):
* TLSv1.3 (IN), TLS handshake, CERT verify (15):
* TLSv1.3 (IN), TLS handshake, Finished (20):
* TLSv1.3 (OUT), TLS change cipher, Change cipher spec (1):
* TLSv1.3 (OUT), TLS handshake, Finished (20):
* SSL connection using TLSv1.3 / TLS_AES_256_GCM_SHA384
* Server certificate:
*  subject: CN=srv-arpege.arpege.lan
*  start date: Jan 13 08:58:08 2027 GMT
*  expire date: Jan 13 08:58:08 2028 GMT
*  issuer: CN=srv-arpege.arpege.lan
*  SSL certificate verify ok.
> GET / HTTP/1.1
> Host: srv-arpege.arpege.lan
> Authorization: Basic anVsaWVuOkJpZG9uLTIwMjQ=
> User-Agent: curl/8.5.0
> Accept: */*
>
< HTTP/1.1 401 Unauthorized
< Server: Microsoft-IIS/10.0
< Content-Type: text/html
< WWW-Authenticate: Basic realm="srv-arpege.arpege.lan"
< Content-Length: 206
<
* Connection #0 to host srv-arpege.arpege.lan left intact
```

::: question
**Je vois encore `Authorization: Basic` ! Rien n'a changé ?**

Vous le voyez parce que vous êtes **dans** `curl`, à une extrémité du tuyau. Regardez ce qui vient avant : le nom de la version, `TLSv1.3`, et le certificat vérifié. Tout ce qui suit est parti chiffré. Quelqu'un posté sur le câble ne voit que des octets, une adresse, et le nom du serveur demandé.
:::

Au chapitre 22, nous avions éteint dans le registre les vieilles versions de TLS. Nous l'avions vérifié sur l'administration à distance. Un site créé depuis obéit-il aussi ? Et parce qu'un seul témoin ne suffit jamais, demandons à une autre machine, avec un autre outil. `openssl` est le couteau suisse des certificats ; il est installé sur `SRV-SAUVEGARDE` :

```console
root@srv-sauvegarde:~# openssl s_client -connect 192.168.20.10:443 -tls1_1 -cipher 'DEFAULT@SECLEVEL=0' </dev/null 2>&1 | grep -E 'alert|Protocol'
40175DA56C7F0000:error:0A00042E:SSL routines:ssl3_read_bytes:tlsv1 alert protocol version:../ssl/record/rec_layer_s3.c:1584:SSL alert number 70
    Protocol  : TLSv1.1
root@srv-sauvegarde:~# openssl s_client -connect 192.168.20.10:443 -tls1_2 </dev/null 2>&1 | grep -E 'alert|New,'
New, TLSv1.2, Cipher is ECDHE-RSA-AES256-GCM-SHA384
```

`alert protocol version` : le serveur refuse la version 1.1. La 1.2 passe. Le réglage de **Schannel** vaut pour tout ce qui parle TLS sur ce serveur, sites compris, même ceux que nous n'avions pas encore créés.

Le même outil sait aussi lire la carte d'identité à voix haute :

```console
root@srv-sauvegarde:~# openssl s_client -connect 192.168.20.10:443 </dev/null 2>/dev/null | openssl x509 -noout -subject -issuer -dates
subject=CN = srv-arpege.arpege.lan
issuer=CN = srv-arpege.arpege.lan
notBefore=Jan 13 08:58:08 2027 GMT
notAfter=Jan 13 08:58:08 2028 GMT
```

Trois choses à relire dans n'importe quel dépannage : **quel nom**, **signé par qui**, **jusqu'à quand**.

### Laisser entrer les bureaux

`PC-COMPTA` n'y arrive pas encore, et vous savez pourquoi : au chapitre 23, le routeur n'a laissé aux bureaux que quatre services.

```powershell
PS C:\Users\User> 80,443 | ForEach-Object { Test-NetConnection 192.168.20.10 -Port $_ -WarningAction SilentlyContinue } | Format-Table RemotePort,TcpTestSucceeded
RemotePort TcpTestSucceeded
---------- ----------------
        80            False
       443            False
```

Une ligne de plus, et une seule. Le port 80 n'est pas invité :

```ios
R-ARPEGE>enable
R-ARPEGE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ARPEGE(config)#ip access-list extended DEPUIS-BUREAUX
R-ARPEGE(config-ext-nacl)#90 permit tcp 192.168.10.0 0.0.0.255 host 192.168.20.10 eq 443
R-ARPEGE(config-ext-nacl)#end
*Jan 13 08:58:08.043: %SYS-5-CONFIG_I: Configured from console by console
R-ARPEGE#write memory
Building configuration...
[OK]
R-ARPEGE#show access-lists DEPUIS-BUREAUX
Extended IP access list DEPUIS-BUREAUX
    10 permit ip host 192.168.10.10 192.168.20.0 0.0.0.255 (118 matches)
    20 permit tcp host 192.168.10.10 host 192.168.10.1 eq 22
    40 permit tcp 192.168.10.0 0.0.0.255 host 192.168.20.10 eq 445
    50 permit tcp 192.168.10.0 0.0.0.255 host 192.168.20.10 eq 3389
    60 permit tcp 192.168.10.0 0.0.0.255 host 192.168.20.10 eq 8530 (6 matches)
    70 permit icmp 192.168.10.0 0.0.0.255 host 192.168.20.10 echo (2 matches)
    80 permit ip 192.168.10.0 0.0.0.255 host 192.168.20.30 (66 matches)
    90 permit tcp 192.168.10.0 0.0.0.255 host 192.168.20.10 eq 443
    100 deny ip any 192.168.20.0 0.0.0.255 log (2 matches)
    110 permit tcp 192.168.10.0 0.0.0.255 any eq www
    120 permit tcp 192.168.10.0 0.0.0.255 any eq 443
```

Elle porte le numéro 90 : juste avant la ligne 100, celle qui refuse tout le reste. La comptabilité a maintenant le droit de passer, mais ne connaît toujours pas notre certificat. Depuis `PC-ADMIN`, avec le compte `depannage` du chapitre 28, nous le lui portons :

```powershell
PS C:\Users\Administrator> $compta = New-PSSession -ComputerName PC-COMPTA -Credential ARPEGE\depannage
PowerShell credential request
Enter your credentials.
Password for user ARPEGE\depannage:
PS C:\Users\Administrator> Copy-Item -ToSession $compta $HOME\agenda.cer C:\Users\Public\agenda.cer
PS C:\Users\Administrator> Invoke-Command -Session $compta { Import-Certificate -FilePath C:\Users\Public\agenda.cer -CertStoreLocation Cert:\LocalMachine\Root }
   PSParentPath: Microsoft.PowerShell.Security\Certificate::LocalMachine\Root

Thumbprint                                Subject              EnhancedKeyUsageList  PSComputerName
----------                                -------              --------------------  --------------
AE290A823933F84EC73BA13BE2F4068E1A1475EA  CN=srv-arpege.arpeg… Server Authentication PC-COMPTA
PS C:\Users\Administrator> Remove-PSSession $compta
```

Et depuis `PC-COMPTA` :

```powershell
PS C:\Users\User> curl.exe -s -o NUL -w "%{http_code} %{ssl_verify_result}" https://srv-arpege.arpege.lan/
401 0
```

### Fermer l'ancienne porte

Le site répond en HTTPS, et tout le monde est content. Mais il répond **aussi** en HTTP. Qui tape l'adresse sans réfléchir passera par l'ancienne porte, mot de passe compris. Installer une porte blindée à côté de l'ancienne n'a jamais arrêté personne :

```powershell
PS C:\Users\Administrator> Get-WebBinding -Name Agenda -Protocol http | Remove-WebBinding
PS C:\Users\Administrator> Get-Website
Name   ID State   Physical Path                 Bindings
----   -- -----   -------------                 --------
Agenda 1  Started C:\Agenda                     https *:443:
PS C:\Users\Administrator> (Get-NetTCPConnection -State Listen | Where-Object LocalPort -in 80,443).LocalPort
443
```

::: info
Sur un site public, on garde souvent le port 80 pour une seule chose : répondre « l'adresse a changé, revenez en `https` ». Chez nous, il y a deux postes, et leur favori est déjà le bon.
:::

### Une date dans le calendrier

Un certificat meurt. Le nôtre est valable un an, et ce jour-là, tout s'arrête d'un coup, un matin, sans prévenir. C'est l'une des pannes les plus fréquentes au monde ; de très grandes entreprises y ont eu droit.

```powershell
PS C:\Users\Administrator> Get-ChildItem Cert:\LocalMachine\My | Format-Table Subject,NotAfter
Subject                  NotAfter
-------                  --------
CN=SRV-ARPEGE            12/21/2027 9:59:57 AM
CN=srv-arpege.arpege.lan 1/13/2028 8:58:08 AM
PS C:\Users\Administrator> Get-ChildItem Cert:\LocalMachine\My | Where-Object NotAfter -lt (Get-Date).AddDays(30)
```

Le premier est celui de l'administration à distance, le second celui de l'agenda. La seconde commande ne répond rien : aucun certificat ne meurt dans les trente jours. Gardez cette commande au chaud, elle servira au prochain chapitre.

### Mettre à jour la photographie

Nous avons ouvert un port, ajouté des règles et changé des services. Que dit le contrôle du matin ?

```powershell
PS C:\Users\Administrator> pwsh -File C:\Administration\controle.ps1
Controle du 01/13/2027 08:58:08
Dernier correctif     : KB5073457
Protection active     : True
Age des signatures    : 0 jour(s)
Exclusions            :
Services modifies     : W3SVC
Ports modifies        : 443
Regles modifiees      : Arpege-Web
Demarrage auto        :
Audit modifie         :
Echecs de connexion   : 2 en 24 h
Journal efface        : 0 fois
Dernier envoi         : il y a 0 minute(s)
```

Il dit la vérité : ce serveur ne ressemble plus à sa photo. Chaque ligne correspond à quelque chose que nous avons voulu, et que nous savons expliquer. **Alors seulement**, on refait la photo :

```powershell
PS C:\Users\Administrator> Set-NetFirewallRule -Name Arpege-Web -LocalPort 443
PS C:\Users\Administrator> C:\Administration\ports.ps1 | Set-Content C:\Administration\ports.txt
PS C:\Users\Administrator> Get-NetFirewallRule -Direction Inbound -Enabled True | Select-Object -ExpandProperty Name | Sort-Object | Set-Content C:\Administration\regles.txt
PS C:\Users\Administrator> Get-Service | Select-Object Name,Status,StartType,UserName,BinaryPathName | Export-Csv C:\Administration\services.csv
PS C:\Users\Administrator> pwsh -File C:\Administration\controle.ps1
Controle du 01/13/2027 08:58:08
Dernier correctif     : KB5073457
Protection active     : True
Age des signatures    : 0 jour(s)
Exclusions            :
Services modifies     :
Ports modifies        :
Regles modifiees      :
Demarrage auto        :
Audit modifie         :
Echecs de connexion   : 2 en 24 h
Journal efface        : 0 fois
Dernier envoi         : il y a 0 minute(s)
```

Et pour finir, un coup d'œil depuis la rue :

```console
user@pc-pirate:~$ nmap -Pn -p 80,443 192.168.20.10
Starting Nmap 7.94 ( https://nmap.org ) at 2027-01-13 08:58 UTC
Nmap scan report for 192.168.20.10
Host is up.
PORT    STATE    SERVICE
80/tcp  filtered http
443/tcp filtered https

Nmap done: 1 IP address (1 host up) scanned in 3.00 seconds
```

Rien n'a changé pour lui. C'est le but.

### À vous de jouer

**1. Le grand nettoyage.** Quelqu'un a « fait le ménage » dans les certificats de `PC-ADMIN`, et l'agenda ne s'ouvre plus :

```powershell
PS C:\Users\Administrator> Get-ChildItem Cert:\LocalMachine\Root | Where-Object Subject -eq 'CN=srv-arpege.arpege.lan' | Remove-Item
PS C:\Users\Administrator> curl.exe https://srv-arpege.arpege.lan/
curl: (60) SSL certificate problem: self-signed certificate
More details here: https://curl.se/docs/sslcerts.html

curl failed to verify the legitimacy of the server and therefore could not
establish a secure connection to it. To learn more about this situation and
how to fix it, please visit the web page mentioned above.
```

Le serveur est-il en panne ? Les autres postes sont-ils touchés ? Réparez sans désactiver la vérification.

**2. L'échéance.** Notre recherche des certificats qui expirent dans les trente jours ne montre rien. Que montrera-t-elle si l'on regarde quatre cents jours devant soi ? Déduisez-en la date à noter dans l'agenda du cabinet.

### Correction

**1. Le grand nettoyage.** Le serveur va très bien, et Marie travaille. Le message parle du **poste** : il reçoit un certificat signé par quelqu'un qu'il ne connaît plus. La confiance se range sur la machine qui vérifie, pas sur celle qui présente. Nous avions gardé une copie du certificat ; rendons-la au magasin :

```powershell
PS C:\Users\Administrator> (Get-PfxCertificate $HOME\agenda.cer).Thumbprint
AE290A823933F84EC73BA13BE2F4068E1A1475EA
PS C:\Users\Administrator> Import-Certificate -FilePath $HOME\agenda.cer -CertStoreLocation Cert:\LocalMachine\Root
   PSParentPath: Microsoft.PowerShell.Security\Certificate::LocalMachine\Root

Thumbprint                                Subject              EnhancedKeyUsageList
----------                                -------              --------------------
AE290A823933F84EC73BA13BE2F4068E1A1475EA  CN=srv-arpege.arpeg… Server Authentication
PS C:\Users\Administrator> curl.exe -s -o NUL -w "%{http_code} %{ssl_verify_result}" https://srv-arpege.arpege.lan/
401 0
```

`401 0` : le site demande un mot de passe, comme il se doit, et la vérification du certificat donne 0, aucune erreur.

La tentation, c'est `-k`, ou le bouton « continuer quand même » du navigateur. La page s'ouvre, et le prochain imposteur passera par le même bouton. Remarquez aussi que l'on a comparé l'empreinte avant d'importer : elle doit être celle que le serveur affiche. Une confiance se donne en connaissance de cause.

**2. L'échéance.**

```powershell
PS C:\Users\Administrator> foreach ($jours in 30,400) { "$jours jours : $((Get-ChildItem Cert:\LocalMachine\My | Where-Object NotAfter -lt (Get-Date).AddDays($jours)).Subject -join ", ")" }
30 jours :
400 jours : CN=SRV-ARPEGE, CN=srv-arpege.arpege.lan
```

Rien à trente jours, mais **deux** certificats à quatre cents. Celui de l'agenda, on l'attendait. L'autre, `CN=SRV-ARPEGE`, c'est celui de WinRM, posé au chapitre 14, et il expirera le premier. Ce jour-là, `Enter-PSSession` refusera d'entrer, et vous chercherez la panne partout sauf dans un certificat vieux d'un an. Si vous l'aviez oublié, l'exercice a fait son travail.

Notez les deux dates avec **un mois d'avance**, et le nom de celui qui s'en occupe. Un certificat expire toujours pendant les vacances de la seule personne qui savait le renouveler.

::: summary
- `Basic` n'est pas du chiffrement : le mot de passe voyage en **base64**, lisible par tous.
- **TLS** apporte deux choses : une conversation illisible, et la preuve de l'identité du serveur.
- Un **certificat** porte un nom, un signataire et une date de fin. Le nom doit être celui que l'on tape.
- `New-WebBinding -Protocol https`, puis `AddSslCertificate(empreinte, "My")`. Une liaison sans certificat ouvre le port et ne répond pas.
- Un certificat auto-signé se **distribue** (`Export-Certificate`, `Import-Certificate` dans `Root`, ou une GPO). On n'apprend jamais aux gens à cliquer sur « Continuer ».
- On retire la liaison `http` quand la liaison `https` marche.
- Un certificat expire : la date se surveille.
:::
