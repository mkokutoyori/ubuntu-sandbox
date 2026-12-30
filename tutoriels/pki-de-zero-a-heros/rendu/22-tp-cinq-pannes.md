## TP : cinq pannes

Inès a un petit sourire. « J'ai monté cinq copies de la boutique, sur cinq ports. Elles sont toutes cassées. À toi. »

### Préparer le désordre

D'abord, il faut fabriquer les cinq pannes. Sur `SRV-AC`, on demande la phrase secrète une seule fois, sans l'afficher :

```console
root@srv-ac:~/emettrice# read -rsp "Phrase de E1 : " PHRASE
Phrase de E1 :
```

```console
root@srv-ac:~/emettrice# export PHRASE
root@srv-ac:~/emettrice# mkdir -p /root/tp && cat > /root/tp/preparer.sh <<'FIN'
cd /root/emettrice
demande() {
  openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout /root/tp/$1.key -out /root/tp/$1.csr \
    -subj "/C=FR/O=Fruitiere de Combelune/CN=$2" -addext "subjectAltName=DNS:$2" 2> /dev/null
}
signe() {
  openssl ca -config emettrice.cnf -batch -notext -passin env:PHRASE -in /root/tp/$1.csr -out /root/tp/$1.crt "${@:2}" 2> /dev/null
}
demande perime   boutique.combelune.example; signe perime   -extensions serveur -startdate 20260901000000Z -enddate 20261130000000Z
demande voisin   boutik.combelune.example;   signe voisin   -extensions serveur
demande orphelin boutique.combelune.example; signe orphelin -extensions serveur
demande metier   boutique.combelune.example; signe metier   -extensions personne
for nom in perime voisin metier; do cat emettrice.crt >> /root/tp/$nom.crt; done
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout /root/tp/test.key -out /root/tp/test.pem -days 3650 -subj "/CN=AC de test" 2> /dev/null
demande inconnu  boutique.combelune.example
openssl x509 -req -in /root/tp/inconnu.csr -CA /root/tp/test.pem -CAkey /root/tp/test.key -CAcreateserial -copy_extensions copy -days 90 -out /root/tp/inconnu.crt 2> /dev/null
cat /root/tp/test.pem >> /root/tp/inconnu.crt
FIN
root@srv-ac:~/emettrice# bash /root/tp/preparer.sh
root@srv-ac:~/emettrice# unset PHRASE
root@srv-ac:~/emettrice# ls /root/tp/*.crt
/root/tp/inconnu.crt  /root/tp/orphelin.crt  /root/tp/voisin.crt
/root/tp/metier.crt   /root/tp/perime.crt
```

::: info
Ne lisez pas trop ce script, il contient les réponses. Retenez seulement la technique : `read -rsp` lit une phrase sans l'afficher, `-passin env:PHRASE` la donne à `openssl` sans qu'elle apparaisse dans la liste des processus, et `unset` l'efface. C'est la moins mauvaise façon de signer dix certificats sans taper la phrase dix fois.
:::

Puis on livre et on installe, depuis `PC-ADMIN` et sur `SRV-WEB` :

```console
root@pc-admin:~/atelier# mkdir -p tp
root@pc-admin:~/atelier# scp root@srv-ac:/root/tp/*.crt root@srv-ac:/root/tp/*.key tp/ > /dev/null
root@pc-admin:~/atelier# ssh root@srv-web mkdir -p /etc/nginx/tls/tp
root@pc-admin:~/atelier# scp tp/* root@srv-web:/etc/nginx/tls/tp/ > /dev/null
root@pc-admin:~/atelier# rm -r tp
root@pc-admin:~/atelier# echo pose
pose
```

```console
root@srv-web:~/tls# port=8441
root@srv-web:~/tls# for nom in perime voisin orphelin metier inconnu; do
  sed -e "s/443/$port/" -e "s|tls/boutique-complet.crt|tls/tp/$nom.crt|" -e "s|tls/boutique.key|tls/tp/$nom.key|" /etc/nginx/sites-available/boutique-tls.conf > /etc/nginx/sites-enabled/tp-$nom.conf
  port=$((port + 1))
done
root@srv-web:~/tls# nginx -t && systemctl reload nginx
nginx: the configuration file /etc/nginx/nginx.conf syntax is ok
nginx: configuration file /etc/nginx/nginx.conf test is successful
```

### L'énoncé

Depuis `PC-CLIENT`, les ports 8441 à 8445 refusent tous de répondre. Pour chacun :

1. quel est le **message** exact ?
2. quelle **commande** montre la cause ?
3. que faut-il **réparer**, et chez qui : au serveur, au guichet, ou chez le client ?

Interdiction d'utiliser `-k`. Cherchez, puis revenez.

### Les symptômes

```console
root@pc-client:~/achats# for port in 8441 8442 8443 8444 8445; do
  echo -n "$port : "
  curl -sS https://boutique.combelune.example:$port/ 2>&1 | head -n 1
done
8441 : curl: (60) SSL certificate problem: certificate has expired
8442 : curl: (60) SSL: no alternative certificate subject name matches target host name 'boutique.combelune.example'
8443 : curl: (60) SSL certificate problem: unable to get local issuer certificate
8444 : curl: (60) SSL certificate problem: unsupported certificate purpose
8445 : curl: (60) SSL certificate problem: self-signed certificate in certificate chain
```

Cinq messages différents. C'est une excellente nouvelle : en matière de certificats, **le message dit presque toujours la vérité**. Encore faut-il le lire en entier au lieu de cliquer.

### Le diagnostic

```console
root@pc-client:~/achats# voir() {
  openssl s_client -connect boutique.combelune.example:$1 -servername boutique.combelune.example -showcerts < /dev/null 2>/dev/null
}
root@pc-client:~/achats# voir 8441 | openssl x509 -noout -subject -dates
subject=C = FR, O = Fruitiere de Combelune, CN = boutique.combelune.example
notBefore=Sep  1 00:00:00 2026 GMT
notAfter=Nov 30 00:00:00 2026 GMT
root@pc-client:~/achats# voir 8442 | openssl x509 -noout -ext subjectAltName
X509v3 Subject Alternative Name:
    DNS:boutik.combelune.example
root@pc-client:~/achats# voir 8443 | grep -c BEGIN
1
root@pc-client:~/achats# voir 8444 | openssl x509 -noout -ext extendedKeyUsage
X509v3 Extended Key Usage:
    TLS Web Client Authentication
root@pc-client:~/achats# voir 8445 | grep -E "^ [0-9] s:|^   i:"
 0 s:C = FR, O = Fruitiere de Combelune, CN = boutique.combelune.example
   i:CN = AC de test
 1 s:CN = AC de test
   i:CN = AC de test
```

`voir` est une petite fonction qui montre ce que le serveur présente ; on verse le résultat dans `openssl x509` pour poser une question précise.

**8441, `certificate has expired`.** Les dates parlent toutes seules : terminé depuis le 30 novembre. *Réparation : au guichet, un nouveau certificat.* Et une question plus gênante : pourquoi personne ne l'a vu venir ? (Chapitre 35.)

**8442, `no alternative certificate subject name matches target host name`.** Le certificat est pour `boutik`, avec un k. Quelqu'un a tapé trop vite, et quelqu'un d'autre a signé sans lire. *Réparation : une nouvelle demande, avec le bon nom.* On ne corrige pas un certificat, on en refait un.

**8443, `unable to get local issuer certificate`.** Un seul `BEGIN` : le serveur a oublié l'intermédiaire. *Réparation : sur le serveur, le fichier avec la chaîne.* Le certificat, lui, est bon.

**8444, `unsupported certificate purpose`.** Le métier est `TLS Web Client Authentication` : c'est une carte de personne, signée avec le mauvais profil. *Réparation : au guichet, avec `-extensions serveur`.*

**8445, `self-signed certificate in certificate chain`.** La chaîne est complète, mais elle mène à une certaine `AC de test`, que personne ne connaît. Un certificat d'essai est arrivé en production. *Réparation : sur le serveur, le vrai certificat.* Et surtout **pas** chez le client, en installant l'AC de test dans son magasin.

| Le message dit | Traduction | On répare |
| --- | --- | --- |
| `certificate has expired` | trop vieux | au guichet |
| `certificate is not yet valid` | trop jeune, ou horloge fausse | l'horloge |
| `no alternative … name matches` | ce n'est pas ce nom-là | au guichet |
| `unable to get local issuer certificate` | il manque un maillon | sur le serveur, en général |
| `unsupported certificate purpose` | mauvais métier | au guichet |
| `self-signed certificate` | signé par lui-même | sur le serveur |
| `self-signed certificate in certificate chain` | racine inconnue | cela dépend : mauvaise chaîne, ou racine à distribuer |

::: question
Le dernier et le quatrième se ressemblent. Comment les distinguer ?
:::

`unable to get local issuer` : je remonte, et il me **manque** quelqu'un. `self-signed in chain` : je remonte jusqu'en haut, je trouve bien une racine, mais **je ne la connais pas**. Dans le premier cas, le serveur n'en a pas assez montré. Dans le second, il a tout montré, et cela ne m'a pas convaincu.

### Une sixième panne, pour la route

En réparant 8441, Inès remplace le certificat, et oublie la clé :

```console
root@srv-web:~/tls# cp /etc/nginx/sites-enabled/tp-perime.conf /root/tp-perime.bak
root@srv-web:~/tls# sed -i 's|tls/tp/perime.crt|tls/boutique-complet.crt|' /etc/nginx/sites-enabled/tp-perime.conf
root@srv-web:~/tls# nginx -t
nginx: [emerg] SSL_CTX_use_PrivateKey("/etc/nginx/tls/tp/perime.key") failed (SSL: error:05800074:x509 certificate routines::key values mismatch)
nginx: configuration file /etc/nginx/nginx.conf test failed
```

`key values mismatch` : le certificat et la clé ne forment pas une paire. Celle-ci ne parvient jamais au client, puisque Nginx refuse la configuration. Voilà pourquoi on tape **toujours** `nginx -t` avant de recharger. Vous connaissez déjà le test qui dit quelle clé va avec quel certificat : c'est la dernière commande du chapitre 10.

### Réparer

Les cinq sites sont des copies de la boutique, et nous avons déjà un bon certificat pour ce nom :

```console
root@srv-web:~/tls# sed -i -e 's|tls/tp/[a-z]*.crt|tls/boutique-complet.crt|' -e 's|tls/tp/[a-z]*.key|tls/boutique.key|' /etc/nginx/sites-enabled/tp-*.conf
root@srv-web:~/tls# nginx -t && systemctl reload nginx
nginx: the configuration file /etc/nginx/nginx.conf syntax is ok
nginx: configuration file /etc/nginx/nginx.conf test is successful
```

```console
root@pc-client:~/achats# for port in 8441 8442 8443 8444 8445; do
  curl -s -o /dev/null -w "$port : %{http_code}\n" https://boutique.combelune.example:$port/
done
8441 : 200
8442 : 200
8443 : 200
8444 : 200
8445 : 200
```

Cinq fois 200. On range :

```console
root@srv-web:~/tls# rm /etc/nginx/sites-enabled/tp-*.conf /etc/nginx/tls/tp/* /root/tp-perime.bak
root@srv-web:~/tls# nginx -t && systemctl reload nginx
nginx: the configuration file /etc/nginx/nginx.conf syntax is ok
nginx: configuration file /etc/nginx/nginx.conf test is successful
```

::: warning
Notre registre, lui, garde la trace de quatre certificats de plus, faits pour cet exercice, dont les clés ont traîné sur trois machines. L'un est déjà périmé. Les trois autres sont valides, signés par notre autorité, et deux d'entre eux portent le nom de la boutique. Que fait-on d'un certificat dont on ne veut plus ? C'est exactement le sujet de la partie suivante.
:::

::: summary
- La méthode : lire le **message** en entier, regarder ce que le serveur **présente** (`s_client -showcerts`), poser **une** question à la fois (`x509 -noout -dates`, `-ext …`).
- Un certificat ne se corrige pas : on en émet un autre.
- `nginx -t` avant chaque `reload`.
- On ne répare jamais une chaîne inconnue en faisant confiance à n'importe qui.
:::
