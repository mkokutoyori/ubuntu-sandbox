## Montrer sa carte

— Un mot de passe de plus ? soupire Anselme. J'en ai déjà quatre. Ils sont sur le tableau de la cave.

Tout le monde se tait un moment, en pensant au tableau de la cave.

Jusqu'ici, seul le serveur montrait ses papiers. TLS prévoit que le client montre aussi les siens. On appelle cela **mTLS**, pour *mutual TLS*, authentification mutuelle. Plus de mot de passe à retenir, à deviner, à réutiliser ou à écrire au tableau.

### Une carte pour Anselme

Sur `PC-ADMIN`, on prépare la clé et la demande. Cette fois, le nom est celui d'une personne, et l'on inscrit une adresse de courrier au lieu d'un nom de machine :

```console
root@pc-admin:~/atelier# openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout anselme-tls.key -out anselme-tls.csr -subj '/C=FR/O=Fruitiere de Combelune/CN=Anselme Vuillet' -addext 'subjectAltName=email:anselme@combelune.example'
-----
root@pc-admin:~/atelier# scp anselme-tls.csr root@srv-ac:/root/emettrice/
anselme-tls.csr                              100%  501     0.5KB/s   00:00
```

Au guichet, on choisit l'autre profil, `personne` :

```console
root@srv-ac:~/emettrice# openssl ca -config emettrice.cnf -extensions personne -in anselme-tls.csr -out anselme-tls.crt -notext -batch 2> /dev/null
Enter pass phrase for /root/emettrice/private/emettrice.key:
root@srv-ac:~/emettrice# openssl x509 -in anselme-tls.crt -noout -subject -ext extendedKeyUsage,subjectAltName
subject=C = FR, O = Fruitiere de Combelune, CN = Anselme Vuillet
X509v3 Extended Key Usage:
    TLS Web Client Authentication
X509v3 Subject Alternative Name:
    email:anselme@combelune.example
```

Le métier est `TLS Web Client Authentication`. Cette carte ouvre des portes, elle ne tient pas de boutique.

```console
root@pc-admin:~/atelier# scp root@srv-ac:/root/emettrice/anselme-tls.crt root@srv-ac:/root/emettrice/chaine.pem .
anselme-tls.crt                              100% 1123     1.1KB/s   00:00
chaine.pem                                   100% 1811     1.8KB/s   00:00
root@pc-admin:~/atelier# scp chaine.pem root@srv-web:/etc/nginx/tls/chaine-clients.pem
chaine.pem                                   100% 1811     1.8KB/s   00:00
```

La carte revient chez vous, et la **chaîne des autorités** part vers `SRV-WEB` : le portier doit savoir quelles cartes il accepte.

### Le portier

```console
root@srv-web:~/tls# cat > /etc/nginx/sites-available/artisans.conf <<'FIN'
server {
    listen 443 ssl;
    server_name artisans.combelune.example;
    ssl_certificate        /etc/nginx/tls/artisans-complet.crt;
    ssl_certificate_key    /etc/nginx/tls/artisans.key;
    ssl_client_certificate /etc/nginx/tls/chaine-clients.pem;
    ssl_verify_client      on;
    ssl_verify_depth       2;
    location / {
        default_type text/plain;
        return 200 "Bonjour $ssl_client_s_dn\n";
    }
}
FIN
root@srv-web:~/tls# ln -s /etc/nginx/sites-available/artisans.conf /etc/nginx/sites-enabled/
root@srv-web:~/tls# nginx -t && systemctl reload nginx
nginx: the configuration file /etc/nginx/nginx.conf syntax is ok
nginx: configuration file /etc/nginx/nginx.conf test is successful
```

Trois lignes font tout le travail :

- `ssl_client_certificate` : j'accepte les cartes émises par **ces** autorités ;
- `ssl_verify_client on` : pas de carte, pas d'entrée ;
- `ssl_verify_depth 2` : je remonte jusqu'à deux maillons au-dessus de la carte, ici l'émettrice et la racine.

Et `$ssl_client_s_dn` donne à l'application le nom inscrit sur la carte. Plus besoin de page de connexion.

### Trois visiteurs

Le premier n'a pas de carte :

```console
root@pc-admin:~/atelier# curl -s https://artisans.combelune.example/ | grep title
<head><title>400 No required SSL certificate was sent</title></head>
```

Le deuxième est Anselme :

```console
root@pc-admin:~/atelier# curl -s --cert anselme-tls.crt --key anselme-tls.key https://artisans.combelune.example/
Bonjour CN=Anselme Vuillet,O=Fruitiere de Combelune,C=FR
```

`Bonjour`. Il n'a rien tapé.

Le troisième est plus vicieux. Il présente un vrai certificat, signé par la bonne autorité, avec la bonne clé… mais c'est celui de la **boutique** :

```console
root@pc-admin:~/atelier# scp root@srv-web:/root/tls/boutique.key emprunt.key
boutique.key                                 100%  241     0.2KB/s   00:00
root@pc-admin:~/atelier# curl -s --cert boutique.crt --key emprunt.key https://artisans.combelune.example/ | grep title
<head><title>400 The SSL certificate error</title></head>
root@pc-admin:~/atelier# rm emprunt.key
```

Refusé. L'autorité est la bonne, la date aussi, mais le métier est `serverAuth`. Voilà à quoi sert `extendedKeyUsage` : sans lui, quiconque pirate un serveur Web repart avec une carte d'employé.

::: warning
Pour cette démonstration, nous avons fait voyager la clé privée de la boutique sur un autre poste. Nous l'avons supprimée aussitôt, et dans la vraie vie cela suffirait à devoir la remplacer. Ne prenez pas cette ligne pour modèle.
:::

Et l'autre, sur `PC-FAUSSAIRE`, s'est écrit une carte au nom d'Anselme :

```console
root@pc-faussaire:/var/www/html# openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout /root/faux.key -out /root/faux.crt -subj '/C=FR/O=Fruitiere de Combelune/CN=Anselme Vuillet'
-----
root@pc-faussaire:/var/www/html# curl -s -k --cert /root/faux.crt --key /root/faux.key https://artisans.combelune.example/ | grep title
<head><title>400 The SSL certificate error</title></head>
```

Refusé aussi, bien sûr. Ce n'est pas le nom qui ouvre la porte, c'est la signature.

### La carte dans son étui

Anselme veut sa carte sur son propre ordinateur. Il lui faut le certificat **et** la clé : c'est le cas du `.p12`.

```console
root@pc-admin:~/atelier# openssl pkcs12 -export -inkey anselme-tls.key -in anselme-tls.crt -certfile chaine.pem -name "Anselme Vuillet" -passout pass:Cuivre-et-epicea-1904 -out anselme.p12
root@pc-admin:~/atelier# openssl pkcs12 -in anselme.p12 -passin pass:Cuivre-et-epicea-1904 -nokeys | grep subject
subject=C = FR, O = Fruitiere de Combelune, CN = Anselme Vuillet
subject=C = FR, O = Fruitiere de Combelune, CN = Combelune Emettrice E1
subject=C = FR, O = Fruitiere de Combelune, CN = Combelune Racine R1
root@pc-admin:~/atelier# curl -s --cert-type P12 --cert anselme.p12:Cuivre-et-epicea-1904 https://artisans.combelune.example/
Bonjour CN=Anselme Vuillet,O=Fruitiere de Combelune,C=FR
```

Tout est dans un fichier, voilé par un mot de passe. On le lui donne sur une clé USB, et on lui dit le mot de passe de vive voix. Une fois installé, on efface le fichier. Il l'ouvrira une fois, pas tous les matins.

::: question
Une clé privée qui a voyagé, même dans un étui… vous disiez qu'elle ne devait jamais bouger ?
:::

C'est vrai, et c'est un compromis. Les bonnes solutions sont une **carte à puce** ou une clé de sécurité USB, dans lesquelles la clé naît et dont elle ne peut pas sortir, ou un poste qui fabrique lui-même sa demande. Nous y viendrons au chapitre 38.

### Comment le client sait-il quelle carte montrer ?

```console
root@pc-admin:~/atelier# openssl s_client -connect artisans.combelune.example:443 -servername artisans.combelune.example < /dev/null 2>/dev/null | sed -n "/Acceptable client/,/Requested/p"
Acceptable client certificate CA names
C = FR, O = Fruitiere de Combelune, CN = Combelune Emettrice E1
C = FR, O = Fruitiere de Combelune, CN = Combelune Racine R1
Requested Signature Algorithms: ECDSA+SHA256:ECDSA+SHA384:ECDSA+SHA512:Ed25519:RSA-PSS+SHA256:RSA-PSS+SHA384:RSA-PSS+SHA512:RSA-PSS+SHA256:RSA-PSS+SHA384:RSA-PSS+SHA512:RSA+SHA256:RSA+SHA384:RSA+SHA512:ECDSA+SHA224:RSA+SHA224
```

Le serveur l'annonce pendant la poignée de main : « j'accepte les cartes émises par ces deux autorités ». Un navigateur s'en sert pour ne proposer que les bonnes. Si un jour l'utilisateur voit une liste vide alors que sa carte est bien installée, c'est presque toujours ici que cela se joue : la chaîne donnée au serveur n'est pas celle qui a signé la carte.

### Authentifier n'est pas autoriser

Dernière chose, et elle est sérieuse. `ssl_verify_client on` laisse entrer **toutes** les cartes de notre autorité : Anselme, Blanche, et la stagiaire qui a eu une carte pour autre chose. Le portier dit *qui* vous êtes. C'est à l'application de dire *ce que vous avez le droit de faire*. Confondre les deux est une façon très courante de donner la comptabilité à tout le monde.

::: summary
- **mTLS** : le client présente aussi un certificat, et prouve qu'il en a la clé. Aucun mot de passe ne circule.
- Le profil `personne` porte `clientAuth`. Un certificat de serveur ne peut pas servir de carte.
- Nginx : `ssl_client_certificate` (les autorités acceptées), `ssl_verify_client on`, et `$ssl_client_s_dn` pour connaître le nom.
- Un `.p12` transporte la carte et sa clé. Le fichier et le mot de passe voyagent séparément.
- Une carte valide dit **qui**. Elle ne dit pas **quels droits**.
:::
