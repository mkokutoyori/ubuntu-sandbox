## Publier

Dans tous nos certificats, il y a trois adresses. Pour l'instant, elles ne mènent nulle part. C'est comme imprimer dix mille étiquettes avec un numéro de téléphone, sans avoir demandé la ligne.

### Ce qui se publie

| Fichier | Contenu | Change |
| --- | --- | --- |
| `racine-r1.crt` | le certificat de la racine | jamais |
| `emettrice-e1.crt` | celui de l'émettrice | jamais |
| `racine-r1.crl` | les certificats révoqués par la racine | tous les 5 mois |
| `emettrice-e1.crl` | ceux révoqués par l'émettrice | **chaque semaine** |

Une **CRL**, *Certificate Revocation List*, est la page des meules rayées. Elle est signée par l'autorité, et elle porte une date de péremption. Nous lui consacrerons le chapitre 23. Pour le moment, nous n'avons rien révoqué, et nous publions pourtant deux listes **vides**.

::: question
À quoi bon publier une liste vide ?
:::

À faire la différence entre « personne n'est révoqué » et « je n'ai pas réussi à savoir ». Pour un logiciel prudent, le second cas est un refus. Une liste vide, signée et fraîche, est une vraie information.

### Deux listes

À la cave d'abord, sur `AC-RACINE` :

```console
root@ac-racine:~/racine# openssl ca -config racine.cnf -gencrl -out racine.crl
Using configuration from racine.cnf
Enter pass phrase for /root/racine/private/racine.key:
root@ac-racine:~/racine# cat racine.crl
-----BEGIN X509 CRL-----
MIIBBTCBiwIBATAKBggqhkjOPQQDAzBMMQswCQYDVQQGEwJGUjEfMB0GA1UECgwW
RnJ1aXRpZXJlIGRlIENvbWJlbHVuZTEcMBoGA1UEAwwTQ29tYmVsdW5lIFJhY2lu
ZSBSMRcNMjcwMTA1MDgwMDAzWhcNMjcwNzA0MDgwMDAzWqAOMAwwCgYDVR0UBAMC
AQEwCgYIKoZIzj0EAwMDaQAwZgIxAIOQZMq/sHf0RENUx7W8VmDsJGNZcrrRoNMQ
j+DAEgNZ2tlwzn3HAikPJmk58TNm3AIxAMyfyCEhYSsqEOdKb1v0BuVMWDqeD8vL
4O0PX0PZd/g8jVDTJlkmmm3sbbxNsphdKg==
-----END X509 CRL-----
```

Le presse-papiers remonte, et l'on fabrique la seconde sur `SRV-AC` :

```console
root@srv-ac:~/emettrice# cat > racine.crl <<'FIN'
-----BEGIN X509 CRL-----
MIIBBTCBiwIBATAKBggqhkjOPQQDAzBMMQswCQYDVQQGEwJGUjEfMB0GA1UECgwW
RnJ1aXRpZXJlIGRlIENvbWJlbHVuZTEcMBoGA1UEAwwTQ29tYmVsdW5lIFJhY2lu
ZSBSMRcNMjcwMTA1MDgwMDAzWhcNMjcwNzA0MDgwMDAzWqAOMAwwCgYDVR0UBAMC
AQEwCgYIKoZIzj0EAwMDaQAwZgIxAIOQZMq/sHf0RENUx7W8VmDsJGNZcrrRoNMQ
j+DAEgNZ2tlwzn3HAikPJmk58TNm3AIxAMyfyCEhYSsqEOdKb1v0BuVMWDqeD8vL
4O0PX0PZd/g8jVDTJlkmmm3sbbxNsphdKg==
-----END X509 CRL-----
FIN
root@srv-ac:~/emettrice# openssl ca -config emettrice.cnf -gencrl -out emettrice.crl
Using configuration from emettrice.cnf
Enter pass phrase for /root/emettrice/private/emettrice.key:
root@srv-ac:~/emettrice# openssl crl -in emettrice.crl -noout -issuer -lastupdate -nextupdate
issuer=C = FR, O = Fruitiere de Combelune, CN = Combelune Emettrice E1
lastUpdate=Jan  5 08:00:03 2027 GMT
nextUpdate=Jan 12 08:00:03 2027 GMT
```

`nextUpdate` est à sept jours. **Notez-le quelque part.** Si le 12 janvier à huit heures personne n'a republié, les logiciels qui vérifient refuseront *tous* les certificats de l'émettrice, y compris les bons. Une CRL périmée est une panne générale.

### La vitrine

Il faut un petit serveur Web. Tout ce que l'on y dépose est en DER, le format attendu à ces adresses :

```console
root@srv-ac:~/emettrice# apt install -y nginx > /dev/null 2>&1
root@srv-ac:~/emettrice# mkdir -p /var/www/pki
root@srv-ac:~/emettrice# chmod 755 /var/www/pki
root@srv-ac:~/emettrice# openssl x509 -in racine.crt -outform DER -out /var/www/pki/racine-r1.crt
root@srv-ac:~/emettrice# openssl x509 -in emettrice.crt -outform DER -out /var/www/pki/emettrice-e1.crt
root@srv-ac:~/emettrice# openssl crl -in racine.crl -outform DER -out /var/www/pki/racine-r1.crl
root@srv-ac:~/emettrice# openssl crl -in emettrice.crl -outform DER -out /var/www/pki/emettrice-e1.crl
root@srv-ac:~/emettrice# chmod 644 /var/www/pki/*
root@srv-ac:~/emettrice# ls -l /var/www/pki
total 16
-rw-r--r-- 1 root root 267 Jan  5 08:00 emettrice-e1.crl
-rw-r--r-- 1 root root 712 Jan  5 08:00 emettrice-e1.crt
-rw-r--r-- 1 root root 265 Jan  5 08:00 racine-r1.crl
-rw-r--r-- 1 root root 540 Jan  5 08:00 racine-r1.crt
```

Quelques centaines d'octets chacun. Aucun secret : des certificats et des listes signées. Remarquez le `chmod 644` : notre `umask 077` avait rendu ces fichiers illisibles pour le serveur Web, ce qui est la panne numéro un de cet exercice.

```console
root@srv-ac:~/emettrice# cat > /etc/nginx/sites-available/pki.conf <<'FIN'
server {
    listen 80 default_server;
    server_name pki.combelune.example;
    root /var/www/pki;
    types {
        application/pkix-cert crt;
        application/pkix-crl  crl;
        text/plain            txt;
    }
}
FIN
root@srv-ac:~/emettrice# rm /etc/nginx/sites-enabled/default
root@srv-ac:~/emettrice# ln -s /etc/nginx/sites-available/pki.conf /etc/nginx/sites-enabled/
root@srv-ac:~/emettrice# nginx -t
nginx: the configuration file /etc/nginx/nginx.conf syntax is ok
nginx: configuration file /etc/nginx/nginx.conf test is successful
root@srv-ac:~/emettrice# systemctl enable --now nginx
Synchronizing state of nginx.service with SysV service script with /lib/systemd/systemd-sysv-install.
Executing: /lib/systemd/systemd-sysv-install enable nginx
Created symlink /etc/systemd/system/multi-user.target.wants/nginx.service → /lib/systemd/system/nginx.service.
root@srv-ac:~/emettrice# systemctl reload nginx
```

La section `types` indique au serveur ce qu'il doit annoncer pour chaque extension. Ce n'est pas une coquetterie : certains clients refusent une CRL présentée comme une page Web.

::: question
En HTTP, sans `s` ? Dans un livre sur les certificats ?
:::

Oui, et tout le monde fait ainsi. D'abord, ces fichiers sont **déjà signés** : celui qui en modifierait un octet en chemin serait démasqué. Ensuite, imaginez l'inverse. Pour lire la liste, il faudrait ouvrir une connexion HTTPS, donc vérifier le certificat du serveur de listes, donc… lire la liste. Le serpent se mord la queue. Ce que l'on perd, c'est la discrétion, et le Faussaire garde un pouvoir : **bloquer** le téléchargement, ou resservir la liste d'hier. C'est à cela que sert `nextUpdate`.

### Vu de l'extérieur

Un client, à l'autre bout d'Internet, sur `PC-CLIENT` :

```console
root@pc-client:~/achats# cd /root/achats
root@pc-client:~/achats# curl -s -o racine-r1.crt -D - http://pki.combelune.example/racine-r1.crt | grep -E "HTTP|Type"
HTTP/1.1 200 OK
Content-Type: application/pkix-cert
root@pc-client:~/achats# curl -s -O http://pki.combelune.example/emettrice-e1.crl
root@pc-client:~/achats# openssl crl -inform DER -in emettrice-e1.crl -noout -text | head -n 12
Certificate Revocation List (CRL):
        Version 2 (0x1)
        Signature Algorithm: ecdsa-with-SHA256
        Issuer: C = FR, O = Fruitiere de Combelune, CN = Combelune Emettrice E1
        Last Update: Jan  5 08:00:03 2027 GMT
        Next Update: Jan 12 08:00:03 2027 GMT
        CRL extensions:
            X509v3 CRL Number:
                1
No Revoked Certificates.
    Signature Algorithm: ecdsa-with-SHA256
    Signature Value:
```

Le bon type, et une liste lisible : son numéro, son émetteur, ses dates, et `No Revoked Certificates`. Le téléphone sonne enfin chez quelqu'un.

::: warning
Ce serveur est modeste, et il est vital : si la vitrine tombe, la vérification de tous vos certificats finit par tomber avec elle. Dans la vraie vie, on en met deux, ou on confie ces quatre fichiers à un hébergeur. Et on **ne** les publie **pas** depuis la machine qui détient la clé de l'émettrice, comme nous venons de le faire. Le laboratoire n'a pas de place pour un serveur de plus ; votre entreprise, si.
:::

::: summary
- On publie les certificats des autorités et leurs CRL, en DER, en HTTP simple, à des adresses qui ne changeront pas.
- Une CRL vide dit « personne n'est révoqué ». L'absence de CRL dit « je ne sais pas », et un client prudent refuse.
- `nextUpdate` est une échéance : la rater, c'est tout arrêter.
- `openssl ca -gencrl` fabrique la liste, `openssl crl -text` la lit.
:::
