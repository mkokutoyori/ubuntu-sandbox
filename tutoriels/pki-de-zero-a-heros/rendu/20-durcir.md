## Durcir

La boutique a une bonne serrure. Reste à vérifier que l'on n'a pas laissé la fenêtre des toilettes ouverte.

### Faire le tour des portes

Essayons toutes les versions du protocole, en demandant au client d'être le moins exigeant possible. Sur `PC-CLIENT` :

```console
root@pc-client:~/achats# for version in tls1 tls1_1 tls1_2 tls1_3; do
  echo -n "$version : "
  openssl s_client -connect boutique.combelune.example:443 -servername boutique.combelune.example -$version -cipher ALL:@SECLEVEL=0 < /dev/null 2>/dev/null | grep -E "^New, TLS" || echo refuse
done
tls1 : refuse
tls1_1 : refuse
tls1_2 : New, TLSv1.2, Cipher is ECDHE-ECDSA-AES256-GCM-SHA384
tls1_3 : New, TLSv1.3, Cipher is TLS_AES_256_GCM_SHA384
```

TLS 1.0 et 1.1 sont refusés. Bonne nouvelle, mais nous n'y sommes pour rien : c'est la bibliothèque du système, sur `SRV-WEB`, qui les écarte. Changez de système, et le résultat peut changer. Une règle de sécurité que l'on n'a pas écrite est un hasard heureux.

| Version | Année | Aujourd'hui |
| --- | --- | --- |
| SSL 2, SSL 3 | 1995, 1996 | interdites, cassées |
| TLS 1.0, TLS 1.1 | 1999, 2006 | officiellement abandonnées en 2021 |
| TLS 1.2 | 2008 | correcte, **si** on choisit ses algorithmes |
| TLS 1.3 | 2018 | à préférer |

### Écrire la règle

Sur `SRV-WEB` :

```console
root@srv-web:~/tls# cat > /etc/nginx/sites-available/boutique-tls.conf <<'FIN'
server {
    listen 443 ssl;
    server_name boutique.combelune.example;
    ssl_certificate     /etc/nginx/tls/boutique-complet.crt;
    ssl_certificate_key /etc/nginx/tls/boutique.key;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-ECDSA-CHACHA20-POLY1305;
    ssl_prefer_server_ciphers on;
    add_header Strict-Transport-Security "max-age=31536000" always;
    root /var/www/site;
    index index.html;
}
FIN
root@srv-web:~/tls# cat > /etc/nginx/sites-available/site.conf <<'FIN'
server {
    listen 80 default_server;
    server_name _;
    return 301 https://boutique.combelune.example$request_uri;
}
FIN
root@srv-web:~/tls# nginx -t && systemctl reload nginx
nginx: the configuration file /etc/nginx/nginx.conf syntax is ok
nginx: configuration file /etc/nginx/nginx.conf test is successful
```

Prenons les ajouts un par un.

**`ssl_protocols TLSv1.2 TLSv1.3`** : ces deux-là, et rien d'autre, quel que soit le système.

**`ssl_ciphers`** ne concerne que TLS 1.2. Trois algorithmes, qui commencent tous par `ECDHE` (donc un secret jetable) et finissent par un chiffrement qui protège aussi l'intégrité (`GCM` ou `POLY1305`). TLS 1.3 n'a pas besoin de réglage, il n'en a pas de mauvais.

**`Strict-Transport-Security`**, ou **HSTS**, est un message au navigateur : « pendant un an, ne viens **plus jamais** me voir en HTTP simple ». Le navigateur s'en souvient. Il transforme lui-même `http://` en `https://`, et surtout il **retire le bouton** « Accepter le risque » en cas de certificat douteux.

::: warning
HSTS est un engagement. Si dans trois mois votre certificat expire, aucun client ne pourra passer outre, même avec la meilleure volonté du monde. C'est le but. Commencez avec une durée courte, un jour ou une semaine, et n'allongez que lorsque le renouvellement est automatique. Et n'ajoutez `includeSubDomains` que si **tous** les sous-domaines sont en HTTPS : l'imprimante du deuxième étage aussi.
:::

Le deuxième fichier change la vieille boutique en HTTP en simple **panneau indicateur** : « c'est par là ».

### Vérifier

```console
root@pc-client:~/achats# for version in tls1 tls1_1 tls1_2 tls1_3; do
  echo -n "$version : "
  openssl s_client -connect boutique.combelune.example:443 -servername boutique.combelune.example -$version -cipher ALL:@SECLEVEL=0 < /dev/null 2>/dev/null | grep -E "^New, TLS" || echo refuse
done
tls1 : refuse
tls1_1 : refuse
tls1_2 : New, TLSv1.2, Cipher is ECDHE-ECDSA-AES256-GCM-SHA384
tls1_3 : New, TLSv1.3, Cipher is TLS_AES_256_GCM_SHA384
```

Le même résultat qu'avant, mais cette fois c'est **nous** qui l'avons décidé. Et le panneau ?

```console
root@pc-client:~/achats# curl -sI http://boutique.combelune.example/commande | grep -E "HTTP|Location"
HTTP/1.1 301 Moved Permanently
Location: https://boutique.combelune.example/commande
root@pc-client:~/achats# curl -sIL http://boutique.combelune.example/ | grep -E "HTTP|Strict"
HTTP/1.1 301 Moved Permanently
HTTP/1.1 200 OK
Strict-Transport-Security: max-age=31536000
```

`301`, déplacé définitivement, avec le chemin conservé : `/commande` reste `/commande`. En suivant le panneau, on arrive bien sur la boutique, qui envoie son message HSTS.

::: question
Pourquoi garder le port 80 ouvert, alors ? Fermons-le !
:::

Parce que des gens tapent `boutique.combelune.example` sans rien devant, et que de vieux liens traînent partout. Ils tomberaient sur une porte murée. Le panneau ne vend rien et ne dit rien de confidentiel. Il reste un petit risque, la **toute première** visite d'un client, que le Faussaire pourrait intercepter avant que HSTS ne soit connu. C'est pour ce cas-là que les navigateurs tiennent une liste de sites « HTTPS d'office », où l'on peut s'inscrire.

### Et la note ?

Vous rencontrerez des outils qui donnent une note à un serveur TLS, de A à F. Pour un site public, le service en ligne *SSL Labs* fait ce travail. Pour un serveur interne, le script libre `testssl.sh` s'exécute chez vous. Ils font exactement ce que nous venons de faire, mille fois plus vite : proposer chaque version et chaque algorithme, un par un, et noter ce qui passe.

Servez-vous-en, et lisez **pourquoi** la note baisse. Un B parce qu'un vieil algorithme reste ouvert pour un automate connu est une décision. Un A sur un site dont personne ne sait qui renouvelle le certificat est un hasard. Refaites l'examen après chaque mise à jour du système : c'est là que les réglages changent dans votre dos.

### Ce que l'on ne règle pas ici

Durcir un serveur TLS, ce n'est pas cocher tout ce qui se coche. C'est savoir **qui** on exclut. Un vieil automate de fromagerie, une borne de paiement de 2012, ne parleront peut-être pas TLS 1.2. Le bon réflexe n'est pas d'ouvrir la fenêtre pour tout le monde, mais de placer cet ancêtre derrière un relais qui, lui, parle correctement au reste du monde.

::: summary
- Écrivez les versions acceptées : `TLSv1.2 TLSv1.3`. Ne comptez pas sur les réglages d'usine.
- En TLS 1.2, seulement des algorithmes en `ECDHE` avec `GCM` ou `CHACHA20-POLY1305`.
- HTTP ne sert plus que de panneau vers HTTPS.
- **HSTS** interdit au navigateur de revenir en HTTP et de contourner une erreur. À allonger progressivement.
:::
