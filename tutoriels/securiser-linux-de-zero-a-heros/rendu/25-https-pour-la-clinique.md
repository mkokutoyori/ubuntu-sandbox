## HTTPS pour la clinique

Regardez la barre d'adresse de votre navigateur : à côté du nom de presque tous les sites, il y a un petit cadenas. Celui de la clinique n'en a pas. Depuis le chapitre 4, cette ligne attend dans notre liste : « le site web n'est pas chiffré ». Le moment est venu de la rayer.

Nous avons maintenant tous les outils en main : les deux clés, la signature, le chiffrement hybride. Il ne manque qu'une pièce, celle qui dit **à qui** appartient une clé publique. Nous allons la fabriquer, la faire signer, l'installer dans `nginx`, puis nous essaierons de tricher pour vérifier que le cadenas tient.

### Ce que voit un curieux

Avant de réparer, mesurons le problème. Sur `SRV-TILLEULS`, lançons une capture du trafic web, comme nous l'avions fait pour le FTP au chapitre 20 :

```console
root@srv-tilleuls:~# cd /root
root@srv-tilleuls:~# tcpdump -i eth0 -w web.pcap tcp port 80 &
[1] 1081
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

Depuis `PC-ADMIN`, faisons comme un client qui remplirait un formulaire pour prendre rendez-vous, avec le nom de son animal et son numéro de téléphone :

```console
root@pc-admin:~# curl -s "http://srv-tilleuls/?animal=Moka&telephone=0612345678"
<html><body><h1>Clinique veterinaire des Tilleuls - dossiers des patients</h1></body></html>
```

De retour sur le serveur, arrêtons la capture (`kill %1` arrête la tâche numéro 1) et cherchons-y la demande et la réponse :

```console
root@srv-tilleuls:~# kill %1
root@srv-tilleuls:~# 11 packets captured
11 packets received by filter
0 packets dropped by kernel
tcpdump -r web.pcap -A | grep -E "GET|<h1>"
reading from file web.pcap, link-type EN10MB (Ethernet), snapshot length 262144
16:01:10.228921 IP 192.168.10.10.49486 > srv-tilleuls.http: Flags [P.], seq 1:109, ack 1, win 511, options [nop,nop,TS val 7251500 ecr 7251500], length 108: HTTP: GET /?animal=Moka&telephone=0612345678 HTTP/1.1
.n.,.n.,GET /?animal=Moka&telephone=0612345678 HTTP/1.1
<html><body><h1>Clinique veterinaire des Tilleuls - dossiers des patients</h1></body></html>
[1]+  Done                    tcpdump -i eth0 -w web.pcap tcp port 80
root@srv-tilleuls:~# rm web.pcap
```

Moka et le numéro de téléphone sont là, lisibles par n'importe quelle machine placée sur le trajet. Et ce n'est pas le pire. Quelqu'un qui peut lire peut souvent aussi **modifier** : remplacer un numéro de compte dans une page, ajouter un programme malveillant dans un téléchargement. HTTP ne chiffre rien, ne vérifie rien, et ne prouve pas que l'on parle au bon serveur.

**HTTPS** est le même HTTP, mais glissé dans un tunnel chiffré. Ce tunnel s'appelle **TLS** (*Transport Layer Security*). Vous le verrez parfois nommé `SSL`, son ancêtre, interdit depuis longtemps mais dont le nom est resté dans la configuration de tous les logiciels.

### Le certificat, une carte d'identité

Souvenez-vous de la question qui terminait le chapitre précédent. Quand un visiteur reçoit une clé publique, qu'est-ce qui lui prouve que c'est bien celle de la clinique ?

Pensez à votre carte d'identité. Elle associe une photo et un nom, et si on la croit, ce n'est pas parce que vous l'affirmez, c'est parce que l'État l'a **signée** et que tout le monde fait confiance à l'État. Un certificat fonctionne exactement ainsi :

| Sur la carte d'identité | Dans le certificat |
|-------------------------|--------------------|
| votre nom | le nom du serveur |
| votre photo | sa clé publique |
| la préfecture | une **autorité de certification** (`CA`, *Certificate Authority*) |
| le tampon de l'État | la **signature** de l'autorité |
| la date de validité | la date de validité |

Le visiteur, lui, possède déjà la clé publique des autorités : votre système en a installé plus d'une centaine d'avance. Il vérifie la signature, et s'il fait confiance à l'autorité, il fait confiance au certificat.

<figure><img src="figures/chaine-de-confiance.svg" alt="La chaîne de confiance : l'autorité signe le certificat, le navigateur connaît l'autorité"/><figcaption>L'autorité signe le certificat du serveur ; le navigateur, qui connaît l'autorité, peut le croire</figcaption></figure>

::: question
Et qui signe pour la clinique ?
:::

Pour un site public, avec un vrai nom de domaine, la réponse tient en deux mots : **Let's Encrypt**. C'est une autorité gratuite, reconnue par tous les navigateurs, et nous en reparlerons à la fin du chapitre. Mais elle ne signe que pour des noms qu'elle peut vérifier sur Internet, et `srv-tilleuls` n'existe que dans notre clinique. Nous allons donc faire ce que font beaucoup d'entreprises pour leurs sites internes : créer **notre propre autorité**. C'est aussi la meilleure façon de comprendre ce que font les autres.

### Créer l'autorité

Premier choix, et il est important : où ranger la clé de l'autorité ? Celui qui la possède peut signer un certificat pour n'importe quel nom, et toutes les machines de la clinique le croiront. Elle ne doit donc **surtout pas** se trouver sur le serveur web, la machine la plus exposée. Nous la garderons sur `PC-ADMIN`, dans un dossier fermé, et protégée par une phrase de passe : l'option `-aes256` chiffre le fichier de la clé. Pour cette fois, travaillons avec le compte `user`, qui possède déjà la clé SSH de Camille :

```console
user@pc-admin:~$ mkdir -m 700 ~/ac
user@pc-admin:~$ cd ~/ac
user@pc-admin:~/ac$ openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -aes256 -out ac.key
Enter PEM pass phrase:
Verifying - Enter PEM pass phrase:
user@pc-admin:~/ac$ ls -l
total 4
-rw------- 1 user user 399 Dec 23 16:01 ac.key
```

La phrase de passe, tapée deux fois, ne s'affiche pas. Choisissez-en une vraie ; la nôtre sera « Les tilleuls fleurissent en juin ».

Il faut maintenant le certificat de l'autorité elle-même. Qui va le signer ? Personne n'est au-dessus d'elle : elle le signe **toute seule**. On parle de certificat **auto-signé** (*self-signed*), et c'est l'option `-x509` de la commande `req` qui le fabrique :

```console
user@pc-admin:~/ac$ cd ~/ac
user@pc-admin:~/ac$ openssl req -x509 -new -key ac.key -sha256 -days 3650 -subj "/C=FR/O=Clinique des Tilleuls/CN=Autorite des Tilleuls" -out ac.crt
Enter pass phrase for ac.key:
user@pc-admin:~/ac$ openssl x509 -in ac.crt -noout -subject -issuer -dates -ext basicConstraints
subject=C = FR, O = Clinique des Tilleuls, CN = Autorite des Tilleuls
issuer=C = FR, O = Clinique des Tilleuls, CN = Autorite des Tilleuls
notBefore=Dec 23 16:01:10 2026 GMT
notAfter=Dec 20 16:01:10 2036 GMT
X509v3 Basic Constraints: critical
    CA:TRUE
```

- `-subj` donne l'identité : le pays (`C`), l'organisation (`O`) et le nom courant (`CN`, *Common Name*) ;
- `-days 3650` la rend valable dix ans, car changer d'autorité oblige à repasser sur toutes les machines.

La seconde commande relit le résultat. `subject` (le titulaire) et `issuer` (le signataire) sont identiques : c'est bien un certificat auto-signé. Et `CA:TRUE` signifie que ce certificat a le droit d'en signer d'autres. Vérifiez toujours que ce droit n'apparaît **que** là.

### La demande de certificat

Passons au serveur. Il fabrique sa propre paire de clés, et la clé privée n'en bougera plus. Puis il prépare une **demande de signature de certificat** (`CSR`, *Certificate Signing Request*) : un formulaire qui contient son nom, sa clé publique, et qu'il signe avec sa clé privée pour prouver qu'il la possède.

```console
root@srv-tilleuls:~# ls -ld /etc/ssl/private
drwx------ 2 root root 4096 Dec 23 14:00 /etc/ssl/private
root@srv-tilleuls:~# cd /etc/ssl/private
root@srv-tilleuls:/etc/ssl/private# openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out srv-tilleuls.key
root@srv-tilleuls:/etc/ssl/private# openssl req -new -key srv-tilleuls.key -subj "/C=FR/O=Clinique des Tilleuls/CN=srv-tilleuls" -out /home/camille/srv-tilleuls.csr
root@srv-tilleuls:/etc/ssl/private# ls -l srv-tilleuls.key /home/camille/srv-tilleuls.csr
-rw-r--r-- 1 root root 420 Dec 23 16:01 /home/camille/srv-tilleuls.csr
-rw------- 1 root root 241 Dec 23 16:01 srv-tilleuls.key
root@srv-tilleuls:/etc/ssl/private# cd
```

`/etc/ssl/private` est l'endroit prévu pour les clés privées : le dossier lui-même est fermé (`drwx------`), et `openssl` a créé la clé lisible par `root` seul. Ne changez jamais ces droits « pour que ça marche » : `nginx` démarre en `root`, lit la clé, puis abandonne ses pouvoirs. Il n'a besoin de rien de plus.

La demande, elle, n'a rien de secret. Allons la chercher depuis `PC-ADMIN`, et regardons ce qu'on nous demande de signer. Un notaire lit toujours l'acte avant de mettre son tampon :

```console
user@pc-admin:~/ac$ cd ~/ac
user@pc-admin:~/ac$ scp camille@srv-tilleuls:srv-tilleuls.csr .
Clinique veterinaire des Tilleuls : acces reserve au personnel.
Toute connexion est journalisee. Un acces non autorise est un delit
(article 323-1 du Code penal).
srv-tilleuls.csr                             100%  420     0.4KB/s   00:00
user@pc-admin:~/ac$ openssl req -in srv-tilleuls.csr -noout -subject -verify
subject=C = FR, O = Clinique des Tilleuls, CN = srv-tilleuls
Certificate request self-signature verify OK
```

Le nom est le bon, et la signature est correcte (`verify OK`). Si le fichier avait été modifié en route, elle ne le serait plus.

### Signer

L'autorité ne se contente pas de tamponner la demande : c'est elle qui décide de ce que le certificat a le droit de faire. Elle l'écrit dans des **extensions**, que nous préparons dans un petit fichier :

```console
user@pc-admin:~/ac$ cd ~/ac
user@pc-admin:~/ac$ cat > srv-tilleuls.ext <<'FIN'
subjectAltName = DNS:srv-tilleuls, IP:192.168.20.10
basicConstraints = CA:FALSE
keyUsage = critical, digitalSignature
extendedKeyUsage = serverAuth
FIN
```

- `subjectAltName` : la liste des noms et des adresses pour lesquels le certificat est valable. **C'est la seule ligne que regardent les navigateurs** : le `CN` n'est plus lu depuis 2017. L'oublier est l'erreur la plus fréquente de tout ce chapitre ;
- `basicConstraints = CA:FALSE` : ce certificat ne peut pas en signer d'autres ;
- `keyUsage` et `extendedKeyUsage` : il sert à prouver l'identité d'un serveur, et à rien d'autre.

Signons, avec la clé et le certificat de l'autorité :

```console
user@pc-admin:~/ac$ cd ~/ac
user@pc-admin:~/ac$ openssl x509 -req -in srv-tilleuls.csr -CA ac.crt -CAkey ac.key -CAcreateserial -days 365 -extfile srv-tilleuls.ext -out srv-tilleuls.crt
Enter pass phrase for ac.key:
Certificate request self-signature ok
subject=C = FR, O = Clinique des Tilleuls, CN = srv-tilleuls
user@pc-admin:~/ac$ ls
ac.crt	ac.key	ac.srl	srv-tilleuls.crt  srv-tilleuls.csr  srv-tilleuls.ext
```

`-CAcreateserial` crée `ac.srl`, un fichier qui mémorise le dernier **numéro de série** donné : chaque certificat a le sien, ce qui permettra d'en annuler un si sa clé est volée. Nous n'avons accordé qu'un an. Plus un certificat est court, moins une clé volée est utile, et les autorités publiques vont d'ailleurs dans ce sens : leurs certificats durent quelques mois, bientôt quelques semaines.

Relisons, puis demandons à `openssl` s'il croit ce certificat, d'abord sans rien lui dire, ensuite en lui présentant notre autorité :

```console
user@pc-admin:~/ac$ cd ~/ac
user@pc-admin:~/ac$ openssl x509 -in srv-tilleuls.crt -noout -subject -issuer -dates -ext subjectAltName
subject=C = FR, O = Clinique des Tilleuls, CN = srv-tilleuls
issuer=C = FR, O = Clinique des Tilleuls, CN = Autorite des Tilleuls
notBefore=Dec 23 16:01:10 2026 GMT
notAfter=Dec 23 16:01:10 2027 GMT
X509v3 Subject Alternative Name:
    DNS:srv-tilleuls, IP Address:192.168.20.10
user@pc-admin:~/ac$ openssl verify srv-tilleuls.crt
C = FR, O = Clinique des Tilleuls, CN = srv-tilleuls
error 20 at 0 depth lookup: unable to get local issuer certificate
error srv-tilleuls.crt: verification failed
user@pc-admin:~/ac$ openssl verify -CAfile ac.crt srv-tilleuls.crt
srv-tilleuls.crt: OK
```

La première vérification échoue : *unable to get local issuer certificate*, « je ne trouve pas le certificat du signataire ». Pour `openssl`, « Autorite des Tilleuls » est une parfaite inconnue. Dès qu'on la lui présente, tout s'éclaire. Gardez ce message en tête, nous allons le retrouver.

### Installer le certificat dans nginx

Renvoyons au serveur le certificat signé, accompagné de celui de l'autorité (la clé de l'autorité, elle, ne voyage **jamais**) :

```console
user@pc-admin:~/ac$ cd ~/ac
user@pc-admin:~/ac$ scp srv-tilleuls.crt ac.crt camille@srv-tilleuls:
Clinique veterinaire des Tilleuls : acces reserve au personnel.
Toute connexion est journalisee. Un acces non autorise est un delit
(article 323-1 du Code penal).
srv-tilleuls.crt                             100%  806     0.8KB/s   00:00
ac.crt                                       100%  733     0.7KB/s   00:00
```

Sur `SRV-TILLEULS`, `install` copie le certificat à sa place avec les bons droits. Et avant d'aller plus loin, un contrôle que tous les administrateurs apprennent un jour à leurs dépens : le certificat et la clé vont-ils ensemble ? Il suffit de comparer l'empreinte de leur clé publique :

```console
root@srv-tilleuls:~# install -m 644 /home/camille/srv-tilleuls.crt /etc/ssl/certs/
root@srv-tilleuls:~# openssl x509 -in /etc/ssl/certs/srv-tilleuls.crt -noout -pubkey | sha256sum
4c9e14e10a10c979cbbac3fccc658e2840a1e2fa6bdc0a354b20e51939ed716f  -
root@srv-tilleuls:~# openssl pkey -in /etc/ssl/private/srv-tilleuls.key -pubout | sha256sum
4c9e14e10a10c979cbbac3fccc658e2840a1e2fa6bdc0a354b20e51939ed716f  -
```

Deux fois la même empreinte : c'est la bonne paire. Il reste à le dire à `nginx`. Ajoutons un second site, à côté du premier :

```console
root@srv-tilleuls:~# cat > /etc/nginx/sites-available/clinique-https <<'FIN'
server {
    listen 443 ssl;
    server_name srv-tilleuls;

    ssl_certificate     /etc/ssl/certs/srv-tilleuls.crt;
    ssl_certificate_key /etc/ssl/private/srv-tilleuls.key;
    ssl_protocols       TLSv1.2 TLSv1.3;

    root /var/www/site;
    index index.html;
}
FIN
root@srv-tilleuls:~# ln -s /etc/nginx/sites-available/clinique-https /etc/nginx/sites-enabled/
root@srv-tilleuls:~# nginx -t
nginx: the configuration file /etc/nginx/nginx.conf syntax is ok
nginx: configuration file /etc/nginx/nginx.conf test is successful
root@srv-tilleuls:~# systemctl reload nginx
root@srv-tilleuls:~# ss -tlnp | grep nginx
LISTEN 0      511          0.0.0.0:80        0.0.0.0:*    users:(("nginx",pid=1187,fd=3),("nginx",pid=1186,fd=3),("nginx",pid=43,fd=3))
LISTEN 0      511          0.0.0.0:443       0.0.0.0:*    users:(("nginx",pid=1187,fd=4),("nginx",pid=1186,fd=4),("nginx",pid=43,fd=4))
```

- `listen 443 ssl` : le port de HTTPS est le 443, celui de HTTP reste le 80 ;
- `ssl_certificate` et `ssl_certificate_key` : la carte d'identité et la clé privée ;
- `ssl_protocols` : les seules versions de TLS acceptées. Les versions 1.0 et 1.1 sont abandonnées depuis 2021.

Le lien dans `sites-enabled` active le site : `nginx` ne lit que ce dossier-là, et `sites-available` sert de réserve. `nginx -t` relit toute la configuration **et ouvre le certificat** avant que l'on touche au serveur en service. Prenez l'habitude de toujours le lancer avant un `reload`. `ss` confirme : `nginx` écoute maintenant sur les deux ports.

### Première visite

Le grand moment. Depuis `PC-ADMIN` :

```console
root@pc-admin:~# curl -m 3 https://srv-tilleuls
curl: (28) Failed to connect to srv-tilleuls port 443 after 3000 ms: Timeout was reached
```

*Timeout*. Avez-vous deviné pourquoi ? Notre pare-feu fait son travail : nous n'avons jamais ouvert le port 443. C'est agaçant, et c'est exactement ce que nous voulions au chapitre 17 : un nouveau service reste invisible tant que personne n'a décidé de l'ouvrir.

```console
root@srv-tilleuls:~# ufw allow 443/tcp
Rule added
Rule added (v6)
root@srv-tilleuls:~# ufw status
Status: active

To                         Action      From
--                         ------      ----
22/tcp                     LIMIT       192.168.10.0/24
80/tcp                     ALLOW       Anywhere
443/tcp                    ALLOW       Anywhere
80/tcp (v6)                ALLOW       Anywhere (v6)
443/tcp (v6)               ALLOW       Anywhere (v6)
```

Deuxième essai :

```console
root@pc-admin:~# curl https://srv-tilleuls
curl: (60) SSL certificate problem: unable to get local issuer certificate
More details here: https://curl.se/docs/sslcerts.html

curl failed to verify the legitimacy of the server and therefore could not
establish a secure connection to it. To learn more about this situation and
how to fix it, please visit the web page mentioned above.
```

On nous répond cette fois, mais `curl` refuse d'aller plus loin, avec le message que nous connaissons déjà. Un navigateur afficherait une grande page rouge : « Votre connexion n'est pas privée ».

::: warning
Tous les tutoriels du monde vous donneront ici la solution facile : l'option `-k` de `curl`, ou le bouton « continuer quand même » du navigateur. Elle coupe la vérification. Le trafic reste chiffré, mais vous ne savez plus **avec qui** vous parlez, et un pirate placé au milieu présentera son propre certificat sans que rien ne le signale. Un cadenas que l'on force à chaque passage n'est plus un cadenas. La bonne réponse est de faire connaître l'autorité.
:::

Sur Ubuntu, on dépose le certificat de l'autorité (terminé par `.crt`) dans `/usr/local/share/ca-certificates`, puis `update-ca-certificates` l'ajoute à la liste de confiance de tout le système :

```console
root@pc-admin:~# cp /home/user/ac/ac.crt /usr/local/share/ca-certificates/clinique-tilleuls.crt
root@pc-admin:~# update-ca-certificates
Updating certificates in /etc/ssl/certs...
1 added, 0 removed; done.
Running hooks in /etc/ca-certificates/update.d...
done.
rehash: warning: skipping ca-certificates.crt,it does not contain exactly one certificate or CRL
root@pc-admin:~# curl -s https://srv-tilleuls
<html><body><h1>Clinique veterinaire des Tilleuls - dossiers des patients</h1></body></html>
```

La page s'affiche, sans option ni avertissement. Le cadenas est là.

### Le poste de l'accueil

Windows a sa propre liste d'autorités. Il faut lui apporter la nôtre aussi, et nous allons la faire passer par le site lui-même. Publions-la, en relevant au passage son empreinte :

```console
root@srv-tilleuls:~# install -m 644 /home/camille/ac.crt /var/www/site/
root@srv-tilleuls:~# openssl x509 -in /var/www/site/ac.crt -noout -fingerprint -sha1
sha1 Fingerprint=BA:5C:4B:B2:65:89:7D:36:9F:9D:79:E9:BE:99:05:12:2A:BC:6F:0B
```

::: question
Attendez : on télécharge l'autorité par une connexion qui n'est pas encore sûre ? Un pirate pourrait donner la sienne !
:::

Excellente remarque. C'est pour cela que nous notons l'empreinte ici, sur le serveur, pour la comparer là-bas. Sur `PC-ACCUEIL`, `Import-Certificate` range le certificat dans le magasin `Root` de la machine, celui des autorités de confiance :

```powershell
PS C:\Users\Administrator> Invoke-WebRequest http://srv-tilleuls/ac.crt -OutFile $HOME\ac.crt
PS C:\Users\Administrator> Import-Certificate -FilePath $HOME\ac.crt -CertStoreLocation Cert:\LocalMachine\Root
   PSParentPath: Microsoft.PowerShell.Security\Certificate::LocalMachine\Root

Thumbprint                                Subject              EnhancedKeyUsageList
----------                                -------              --------------------
BA5C4BB265897D369F9D79E9BE9905122ABC6F0B  CN=Autorite des Til…
PS C:\Users\Administrator> (Invoke-WebRequest https://srv-tilleuls).StatusCode
200
```

Le `Thumbprint` affiché par Windows (*empreinte du pouce*) est l'empreinte SHA-1 du certificat. Comparez-la, caractère par caractère, à celle du serveur (les deux-points en moins) : si elles sont identiques, c'est bien notre autorité. Le code `200` de la dernière ligne confirme que le poste de l'accueil accepte désormais le site.

Dans une entreprise de deux cents postes, on ne fait évidemment pas cela à la main : c'est le contrôleur de domaine qui distribue l'autorité.

### Essayons de tricher

Notre certificat est valable pour `srv-tilleuls` et pour `192.168.20.10`. Que se passe-t-il si quelqu'un s'en sert pour un autre nom ? L'option `--resolve` de `curl` nous permet de faire semblant que `banque.example` se trouve à l'adresse du serveur, comme le ferait un pirate qui aurait truqué l'annuaire :

```console
root@pc-admin:~# curl -s -o /dev/null -w "%{http_code}\n" https://192.168.20.10
200
root@pc-admin:~# curl --resolve banque.example:443:192.168.20.10 https://banque.example
curl: (60) SSL: no alternative certificate subject name matches target host name 'banque.example'
More details here: https://curl.se/docs/sslcerts.html

curl failed to verify the legitimacy of the server and therefore could not
establish a secure connection to it. To learn more about this situation and
how to fix it, please visit the web page mentioned above.
```

L'adresse passe, le faux nom est refusé : *no alternative certificate subject name matches*. L'autorité est connue, la signature est bonne, mais ce n'est **pas la bonne carte d'identité**. Un pirate peut détourner un nom ; il ne peut pas obtenir le certificat qui va avec.

### Fermer la vieille porte

Le site répond en HTTPS, mais il répond toujours en HTTP. Un client qui tape `srv-tilleuls` sans rien devant arrive sur la porte non chiffrée. Transformons cette porte en simple panneau « entrez par l'autre côté » :

```console
root@srv-tilleuls:~# cat > /etc/nginx/sites-available/site.conf <<'FIN'
server {
    listen 80 default_server;
    server_name _;
    return 301 https://$host$request_uri;
}
FIN
root@srv-tilleuls:~# sed -i '/ssl_protocols/a\    add_header Strict-Transport-Security "max-age=31536000" always;' /etc/nginx/sites-available/clinique-https
root@srv-tilleuls:~# grep -A 1 ssl_protocols /etc/nginx/sites-available/clinique-https
    ssl_protocols       TLSv1.2 TLSv1.3;
    add_header Strict-Transport-Security "max-age=31536000" always;
root@srv-tilleuls:~# nginx -t && systemctl reload nginx
nginx: the configuration file /etc/nginx/nginx.conf syntax is ok
nginx: configuration file /etc/nginx/nginx.conf test is successful
```

`return 301` signifie « déménagé définitivement », et `$host$request_uri` reprend le nom et la page demandés. Quant à la ligne `Strict-Transport-Security` (**HSTS** pour les intimes), elle s'adresse au navigateur : « pendant un an, ne m'appelle plus jamais en HTTP, même si on te le demande ». Cela protège la toute première seconde de la visite, celle où un pirate pourrait intercepter le panneau.

```console
root@pc-admin:~# curl -sI http://srv-tilleuls/ | grep -E "^HTTP|^Location"
HTTP/1.1 301 Moved Permanently
Location: https://srv-tilleuls/
root@pc-admin:~# curl -sIL http://srv-tilleuls/ | grep -E "^HTTP|^Location|^Strict"
HTTP/1.1 301 Moved Permanently
Location: https://srv-tilleuls/
HTTP/1.1 200 OK
Strict-Transport-Security: max-age=31536000
```

Sans `-L`, `curl` s'arrête au panneau ; avec `-L` (*location*), il suit la direction indiquée et arrive sur le site chiffré.

::: warning
N'activez HSTS que lorsque HTTPS fonctionne parfaitement. Le jour où votre certificat expire, un navigateur qui a mémorisé cette consigne refusera d'afficher le site, sans même proposer de continuer.
:::

### Voir le tunnel

`openssl s_client` est un client TLS brut : il ouvre le tunnel et décrit ce qu'il voit. `-servername` lui dit quel site demander (une même adresse peut en héberger plusieurs), et `-brief` de s'en tenir à l'essentiel. Demandons-lui ensuite de se présenter avec la vieille version 1.1 :

```console
root@pc-admin:~# openssl s_client -connect srv-tilleuls:443 -servername srv-tilleuls -brief </dev/null
CONNECTION ESTABLISHED
Protocol version: TLSv1.3
Ciphersuite: TLS_AES_256_GCM_SHA384
Peer certificate: C = FR, O = Clinique des Tilleuls, CN = srv-tilleuls
Hash used: SHA256
Signature type: ECDSA
Verification: OK
Server Temp Key: X25519, 253 bits
DONE
root@pc-admin:~# openssl s_client -connect srv-tilleuls:443 -servername srv-tilleuls -brief -tls1_1 </dev/null
40271D36067F0000:error:0A0000BF:SSL routines:tls_setup_handshake:no protocols available:../ssl/statem/statem_lib.c:104:
```

La première connexion utilise `TLSv1.3`, avec `AES` et `SHA384` : vous reconnaissez les outils du chapitre précédent. `Server Temp Key` est la clé de session, négociée pour l'occasion et jetée ensuite, et le certificat est jugé valable (`Verification: OK`). La seconde connexion n'a même pas lieu : *no protocols available*. L'OpenSSL d'Ubuntu refuse de **parler** TLS 1.1, et notre serveur aurait de toute façon refusé de lui répondre.

Refaisons enfin la capture du début, avec la même visite, mais en HTTPS :

```console
root@srv-tilleuls:~# tcpdump -i eth0 -w web.pcap tcp port 443 &
[1] 1200
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```console
root@pc-admin:~# curl -s "https://srv-tilleuls/?animal=Moka&telephone=0612345678"
<html><body><h1>Clinique veterinaire des Tilleuls - dossiers des patients</h1></body></html>
```

```console
root@srv-tilleuls:~# kill %1
root@srv-tilleuls:~# 17 packets captured
17 packets received by filter
0 packets dropped by kernel
tcpdump -r web.pcap -A | grep -cE "GET|Moka|<h1>"
reading from file web.pcap, link-type EN10MB (Ethernet), snapshot length 262144
0
[1]+  Done                    tcpdump -i eth0 -w web.pcap tcp port 443
root@srv-tilleuls:~# rm web.pcap
```

Zéro. Pas de `GET`, pas de Moka, pas de téléphone. Un curieux sait encore *que* `PC-ADMIN` a parlé au serveur, et à quelle heure, mais il ne sait plus ce qu'ils se sont dit.

### Ouvrir la porte du routeur

Et les clients de la clinique, chez eux ? Depuis Internet, notre routeur ne laisse entrer que le port 80, qui ne sert plus que de panneau. Essayons depuis `PC-PIRATE`, qui jouera pour une fois un client honnête :

```console
root@pc-pirate:~# curl -m 3 https://192.168.20.10
curl: (7) Failed to connect to 192.168.20.10 port 443 after 0 ms: Couldn't connect to server
```

Le routeur refuse, comme nous le lui avons demandé au chapitre 18. Ajoutons la règle, en l'insérant à sa place grâce à son numéro, 25, entre la ligne 20 et la ligne 30 :

```ios
R-TILLEULS#enable
R-TILLEULS#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-TILLEULS(config)#ip access-list extended DEPUIS-INTERNET
R-TILLEULS(config-ext-nacl)#25 permit tcp any host 192.168.20.10 eq 443
R-TILLEULS(config-ext-nacl)#end
*Dec 23 16:01:13.244: %SYS-5-CONFIG_I: Configured from console by console
R-TILLEULS#show access-lists DEPUIS-INTERNET
Extended IP access list DEPUIS-INTERNET
    remark Trafic qui arrive d Internet
    10 deny ip 192.168.0.0 0.0.255.255 any
    20 permit tcp any host 192.168.20.10 eq www (8 matches)
    25 permit tcp any host 192.168.20.10 eq 443
    30 permit icmp any host 192.168.20.10 echo
    40 permit tcp any 192.168.0.0 0.0.255.255 established (5 matches)
    50 permit icmp any 192.168.0.0 0.0.255.255 echo-reply (1 match)
    60 deny ip any any log (2033 matches)
R-TILLEULS#copy running-config startup-config
Building configuration...
[OK]
Building configuration...

[OK]
```

```console
root@pc-pirate:~# curl -m 3 https://192.168.20.10
curl: (60) SSL certificate problem: unable to get local issuer certificate
More details here: https://curl.se/docs/sslcerts.html

curl failed to verify the legitimacy of the server and therefore could not
establish a secure connection to it. To learn more about this situation and
how to fix it, please visit the web page mentioned above.
```

Le client arrive jusqu'au certificat, mais il ne connaît pas notre autorité, et il ne la connaîtra jamais : on ne va pas demander à chaque propriétaire de chat d'installer un fichier. Notre autorité privée est parfaite pour les machines que nous administrons, et pour elles seules. Pour le public, il faut une autorité que tout le monde connaît déjà.

::: info
**Let's Encrypt**, donc. Avec un vrai nom de domaine (`clinique-des-tilleuls.fr`, par exemple) qui mène à votre serveur, tout ce que vous venez de faire tient en une commande : `certbot --nginx`. Le programme crée la clé et la demande, prouve à l'autorité que vous tenez bien ce nom (elle vient chercher sur votre port 80 un fichier qu'il y a déposé), reçoit le certificat, modifie `nginx` et ajoute la redirection. Le certificat dure 90 jours, et une tâche planifiée le renouvelle toute seule. Mais maintenant, vous savez ce qui se passe derrière le rideau, et vous saurez réparer le jour où le rideau se coince.
:::

### Le piège de la date

Un certificat qui expire est la panne la plus bête, et l'une des plus fréquentes : même de très grands sites y ont eu droit. `-checkend` répond à la question « sera-t-il encore valable dans N secondes ? ». Trente jours font 2 592 000 secondes :

```console
root@srv-tilleuls:~# cd /etc/ssl/certs
root@srv-tilleuls:/etc/ssl/certs# openssl x509 -in srv-tilleuls.crt -noout -enddate -checkend 2592000
notAfter=Dec 23 16:01:10 2027 GMT
Certificate will not expire
root@srv-tilleuls:/etc/ssl/certs# echo "code de retour : $?"
code de retour : 0
root@srv-tilleuls:/etc/ssl/certs# openssl x509 -in srv-tilleuls.crt -noout -checkend 34560000
Certificate will expire
root@srv-tilleuls:/etc/ssl/certs# echo "code de retour : $?"
code de retour : 1
root@srv-tilleuls:/etc/ssl/certs# cd
```

La première réponse est rassurante, et le code de retour vaut 0. Pour la seconde, nous avons demandé 400 jours, plus que la durée du certificat : le code vaut 1. C'est tout ce qu'il faut à un petit script lancé chaque semaine par `cron` pour vous envoyer un message un mois avant la catastrophe :

```console
root@srv-tilleuls:~# cat > /etc/cron.weekly/certificat-clinique <<'FIN'
#!/bin/sh
openssl x509 -in /etc/ssl/certs/srv-tilleuls.crt -noout -checkend 2592000 >/dev/null ||
    logger -p daemon.warning "Le certificat du site expire dans moins de 30 jours"
FIN
root@srv-tilleuls:~# chmod 755 /etc/cron.weekly/certificat-clinique
root@srv-tilleuls:~# /etc/cron.weekly/certificat-clinique; echo "code de retour : $?"
code de retour : 0
root@srv-tilleuls:~# run-parts --test /etc/cron.weekly
/etc/cron.weekly/0anacron
/etc/cron.weekly/certificat-clinique
/etc/cron.weekly/man-db
```

Comme les tâches de `cron` tournent en `root`, le script a sa place dans `/etc/cron.weekly`, avec les droits `755`. `logger` écrit le message dans le journal du système, que nous apprendrons à lire au prochain chapitre.

### Le bilan

```console
root@srv-tilleuls:~# nginx -t
nginx: the configuration file /etc/nginx/nginx.conf syntax is ok
nginx: configuration file /etc/nginx/nginx.conf test is successful
root@srv-tilleuls:~# ss -tlnp | grep nginx | wc -l
2
root@srv-tilleuls:~# stat -c "%a %U %n" /etc/ssl/private /etc/ssl/private/srv-tilleuls.key
700 root /etc/ssl/private
600 root /etc/ssl/private/srv-tilleuls.key
root@srv-tilleuls:~# openssl verify -CAfile /var/www/site/ac.crt /etc/ssl/certs/srv-tilleuls.crt
/etc/ssl/certs/srv-tilleuls.crt: OK
root@srv-tilleuls:~# ufw status | grep 443
443/tcp                    ALLOW       Anywhere
443/tcp (v6)               ALLOW       Anywhere (v6)
```

Le site répond en HTTPS, HTTP n'est plus qu'un panneau, la clé est fermée à double tour et le certificat est surveillé. Dans notre liste du chapitre 4, une ligne de plus est rayée :

| Problème | État |
|----------|------|
| le site web n'est pas chiffré | **réglé** |

Le lab `25-clinique-chiffree.json` contient la clinique dans l'état exact où nous la laissons. Il servira de point de départ à la partie suivante.

La clinique est maintenant bien fermée, et ce qui en sort est illisible. Mais une bonne serrure n'empêche pas quelqu'un d'essayer, et parfois de réussir. La partie 7 répond à une autre question, celle que l'on oublie trop souvent : **comment saurez-vous que quelqu'un est entré ?**

::: summary
- HTTP circule en clair : n'importe qui sur le trajet peut lire et modifier. **HTTPS** est HTTP dans un tunnel **TLS**, sur le port 443.
- Un **certificat** associe un nom et une clé publique, avec la signature d'une **autorité de certification**. Le client le croit s'il connaît l'autorité.
- Les étapes : une clé privée (`openssl genpkey`), une demande (`openssl req -new`), la signature par l'autorité (`openssl x509 -req -CA … -extfile`), la vérification (`openssl verify -CAfile`).
- Les noms comptent dans `subjectAltName`, pas dans le `CN`. `CA:FALSE` pour un serveur.
- La clé de l'autorité reste loin du serveur web ; la clé du serveur ne quitte jamais `/etc/ssl/private`.
- `update-ca-certificates` (Ubuntu) et `Import-Certificate` (Windows) font connaître une autorité à une machine. Ne prenez jamais l'habitude de `curl -k`.
- Dans `nginx` : `listen 443 ssl`, `ssl_certificate`, `ssl_certificate_key`, `ssl_protocols TLSv1.2 TLSv1.3` ; `nginx -t` avant chaque `reload`.
- Une redirection `301` et l'en-tête **HSTS** ferment la porte HTTP. Pensez au pare-feu **et** au routeur.
- `openssl s_client -brief` montre le tunnel, `openssl x509 -checkend` surveille la date d'expiration.
- Pour un site public, **Let's Encrypt** et `certbot` font tout cela gratuitement.
:::
