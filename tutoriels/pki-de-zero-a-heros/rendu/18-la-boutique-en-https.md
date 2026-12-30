# Partie 4 : TLS, le certificat au travail {.part}

::: part-intro
Un certificat dans un tiroir ne protège personne. Dans cette partie, la boutique passe en HTTPS, nous regardons deux machines se serrer la main au ralenti, nous fermons les portes trop vieilles, et les artisans entrent avec leur carte. Puis Inès casse tout, cinq fois, pour vous entraîner.
:::

## La boutique en HTTPS

**TLS** (*Transport Layer Security*) est le protocole qui se glisse entre le réseau et l'application, et qui apporte trois choses : on sait **à qui** on parle, personne ne **lit**, personne ne **modifie**. HTTPS, c'est HTTP posé dessus. Vous entendrez aussi « SSL » : c'est le nom de ses ancêtres, tous interdits aujourd'hui. Le nom est resté, comme on « raccroche » encore un téléphone qui n'a plus de crochet.

Le certificat s'occupe du « à qui ». C'est la seule des trois que la cryptographie ne pouvait pas résoudre seule, vous vous souvenez ?

### Ranger

Sur `SRV-WEB`, donnons aux clés un domicile décent :

```console
root@srv-web:~/tls# mkdir -p -m 700 /etc/nginx/tls
root@srv-web:~/tls# install -m 600 boutique.key artisans.key /etc/nginx/tls/
root@srv-web:~/tls# install -m 644 boutique.crt boutique-complet.crt artisans-complet.crt /etc/nginx/tls/
root@srv-web:~/tls# ls -l /etc/nginx/tls
total 20
-rw-r--r-- 1 root root 2156 Jan  5 08:00 artisans-complet.crt
-rw------- 1 root root  241 Jan  5 08:00 artisans.key
-rw-r--r-- 1 root root 2197 Jan  5 08:00 boutique-complet.crt
-rw-r--r-- 1 root root 1176 Jan  5 08:00 boutique.crt
-rw------- 1 root root  241 Jan  5 08:00 boutique.key
```

`install` copie et fixe les droits en un seul geste. Les clés sont en `600`, les certificats en `644`. Le serveur Nginx lit les clés en tant que `root` au démarrage, puis ses processus de travail continuent avec un compte sans privilège : ils n'ont pas à pouvoir ouvrir le fichier.

### Première tentative

```console
root@srv-web:~/tls# cat > /etc/nginx/sites-available/boutique-tls.conf <<'FIN'
server {
    listen 443 ssl;
    server_name boutique.combelune.example;
    ssl_certificate     /etc/nginx/tls/boutique.crt;
    ssl_certificate_key /etc/nginx/tls/boutique.key;
    root /var/www/site;
    index index.html;
}
FIN
root@srv-web:~/tls# ln -s /etc/nginx/sites-available/boutique-tls.conf /etc/nginx/sites-enabled/
root@srv-web:~/tls# nginx -t && systemctl reload nginx
nginx: the configuration file /etc/nginx/nginx.conf syntax is ok
nginx: configuration file /etc/nginx/nginx.conf test is successful
root@srv-web:~/tls# ss -tln | grep 443
LISTEN 0      511          0.0.0.0:443       0.0.0.0:*
```

Deux lignes nouvelles seulement, `ssl_certificate` et `ssl_certificate_key`, et le mot `ssl` après `443`. La syntaxe est bonne, le serveur écoute. Un client essaie, sur `PC-CLIENT` :

```console
root@pc-client:~/achats# curl https://boutique.combelune.example/
curl: (60) SSL certificate problem: unable to get local issuer certificate
More details here: https://curl.se/docs/sslcerts.html

curl failed to verify the legitimacy of the server and therefore could not
establish a secure connection to it. To learn more about this situation and
how to fix it, please visit the web page mentioned above.
```

Vous reconnaissez le message ? Le client a **notre racine** dans son magasin, il a reçu un certificat signé par l'émettrice, et il ne sait pas relier les deux. Voyons ce que le serveur a réellement montré :

```console
root@pc-client:~/achats# openssl s_client -connect boutique.combelune.example:443 -servername boutique.combelune.example < /dev/null 2>/dev/null | sed -n "/Certificate chain/,/^---/p"
Certificate chain
 0 s:C = FR, O = Fruitiere de Combelune, CN = boutique.combelune.example
   i:C = FR, O = Fruitiere de Combelune, CN = Combelune Emettrice E1
   a:PKEY: id-ecPublicKey, 256 (bit); sigalg: ecdsa-with-SHA256
   v:NotBefore: Jan  5 08:00:03 2027 GMT; NotAfter: Apr  5 08:00:03 2027 GMT
---
```

Un seul certificat, le numéro `0`. `s:` est le titulaire (*subject*), `i:` l'émetteur (*issuer*). La chaîne s'arrête là. Nous avons donné à Nginx `boutique.crt` au lieu de `boutique-complet.crt`.

::: question
C'est étrange, chez moi, sur un vrai site mal configuré, Firefox et Chrome affichent la page quand même !
:::

C'est tout le vice de cette panne. Certains navigateurs se débrouillent : ils ont déjà rencontré l'intermédiaire ailleurs et l'ont gardé, ou bien ils vont le chercher à l'adresse `caIssuers` écrite dans le certificat. `curl`, les applications mobiles, les scripts, Java, eux, refusent. Résultat : « chez moi, ça marche », et le partenaire qui se connecte par programme est en panne depuis lundi.

### La bonne chaîne

```console
root@srv-web:~/tls# sed -i 's|tls/boutique.crt|tls/boutique-complet.crt|' /etc/nginx/sites-available/boutique-tls.conf
root@srv-web:~/tls# nginx -t && systemctl reload nginx
nginx: the configuration file /etc/nginx/nginx.conf syntax is ok
nginx: configuration file /etc/nginx/nginx.conf test is successful
```

```console
root@pc-client:~/achats# curl https://boutique.combelune.example/
<html><body><h1>Fruitiere de Combelune - la boutique</h1></body></html>
```

Le voilà, le cadenas. Regardons ce qui a changé, avec toutes les vérifications :

```console
root@pc-client:~/achats# openssl s_client -connect boutique.combelune.example:443 -servername boutique.combelune.example -verify_hostname boutique.combelune.example -CApath /etc/ssl/certs < /dev/null 2>/dev/null | grep -E "^ [0-9] s:|^   i:|Verif"
 0 s:C = FR, O = Fruitiere de Combelune, CN = boutique.combelune.example
   i:C = FR, O = Fruitiere de Combelune, CN = Combelune Emettrice E1
 1 s:C = FR, O = Fruitiere de Combelune, CN = Combelune Emettrice E1
   i:C = FR, O = Fruitiere de Combelune, CN = Combelune Racine R1
Verification: OK
Verified peername: boutique.combelune.example
Verify return code: 0 (ok)
```

Deux maillons à présent. L'émetteur du `0` est le titulaire du `1`, et l'émetteur du `1` est la racine, que le client avait déjà. `Verify return code: 0 (ok)` est la plus jolie phrase de tout `openssl`.

<figure><img src="figures/chaine.svg" alt="La boutique est signée par l'émettrice, l'émettrice par la racine ; le serveur envoie les deux premières, le client possède la troisième"/><figcaption>Le serveur envoie deux maillons, le client possède le dernier</figcaption></figure>

::: info
`s_client` est votre stéthoscope. `-connect` dit **où** se connecter, `-servername` dit **quel nom** demander : un même serveur peut héberger dix sites, et il choisit le certificat d'après ce nom (cela s'appelle le **SNI**). Oubliez `-servername`, et vous ausculterez le mauvais patient.
:::

### Et le Faussaire ?

Il ne s'avoue pas vaincu. Sur `PC-FAUSSAIRE`, il se fabrique un certificat au nom de la boutique :

```console
root@pc-faussaire:/var/www/html# mkdir -p -m 700 /etc/nginx/tls
root@pc-faussaire:/var/www/html# openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout /etc/nginx/tls/boutique.key -out /etc/nginx/tls/boutique.crt -days 90 -subj '/C=FR/O=Fruitiere de Combelune/CN=boutique.combelune.example' -addext 'subjectAltName=DNS:boutique.combelune.example'
-----
root@pc-faussaire:/var/www/html# cat > /etc/nginx/sites-enabled/faux.conf <<'FIN'
server {
    listen 443 ssl;
    server_name boutique.combelune.example;
    ssl_certificate     /etc/nginx/tls/boutique.crt;
    ssl_certificate_key /etc/nginx/tls/boutique.key;
    root /var/www/html;
    index index.html;
}
FIN
root@pc-faussaire:/var/www/html# nginx -t && systemctl reload nginx
nginx: the configuration file /etc/nginx/nginx.conf syntax is ok
nginx: configuration file /etc/nginx/nginx.conf test is successful
```

Le nom est parfait. L'organisation aussi. Il détourne de nouveau un client vers sa machine :

```console
root@pc-client:~/achats# curl --resolve boutique.combelune.example:443:203.0.113.66 https://boutique.combelune.example/
curl: (60) SSL certificate problem: self-signed certificate
More details here: https://curl.se/docs/sslcerts.html

curl failed to verify the legitimacy of the server and therefore could not
establish a secure connection to it. To learn more about this situation and
how to fix it, please visit the web page mentioned above.
```

`self-signed certificate`. Terminé. Au chapitre 6, ce même détournement avait fonctionné, avec un message `Verified OK` en prime. Aujourd'hui le client n'a pas eu à réfléchir, à comparer, ni à se méfier. **La machine l'a fait pour lui.**

Pour gagner, il faudrait au Faussaire une signature de l'émettrice. Elle est sur `SRV-AC`, derrière une phrase secrète, et il y a quelqu'un qui lit les demandes.

::: warning
Notez l'option `-k` de `curl`, ou le bouton « Accepter le risque ». Ils font une chose très simple : ils ramènent au chapitre 6. La connexion est chiffrée, oui. Avec le Faussaire.
:::

::: summary
- TLS apporte l'identité, le secret et l'intégrité. L'identité vient du certificat.
- Nginx : `ssl_certificate` reçoit la **chaîne** (serveur puis émettrice), `ssl_certificate_key` la clé.
- `unable to get local issuer certificate` chez le client : le serveur a oublié l'intermédiaire. Certains navigateurs masquent la panne, les programmes non.
- `openssl s_client -connect … -servername …` montre ce que le serveur présente vraiment.
- Ignorer l'erreur de certificat, c'est accepter de parler au Faussaire en toute confidentialité.
:::
