## Le guichet

La racine dort. L'émettrice, elle, ouvre boutique : elle va signer tous les jours, pour des gens pressés, qui rempliront mal leurs formulaires. Il lui faut un règlement solide.

### Le règlement de l'émettrice

Sur `SRV-AC` :

```console
root@srv-ac:~/emettrice# cat > emettrice.cnf <<'FIN'
[ ca ]
default_ca = emettrice

[ emettrice ]
dir              = /root/emettrice
database         = $dir/index.txt
rand_serial      = yes
crlnumber        = $dir/crlnumber
new_certs_dir    = $dir/emis
certificate      = $dir/emettrice.crt
private_key      = $dir/private/emettrice.key
default_md       = sha256
default_days     = 90
default_crl_days = 7
policy           = politique
copy_extensions  = copy
unique_subject   = no

[ politique ]
countryName      = match
organizationName = match
commonName       = supplied

[ serveur ]
basicConstraints       = critical, CA:FALSE
keyUsage               = critical, digitalSignature
extendedKeyUsage       = serverAuth
subjectKeyIdentifier   = hash
authorityKeyIdentifier = keyid:always
authorityInfoAccess    = OCSP;URI:http://ocsp.combelune.example/, caIssuers;URI:http://pki.combelune.example/emettrice-e1.crt
crlDistributionPoints  = URI:http://pki.combelune.example/emettrice-e1.crl

[ personne ]
basicConstraints       = critical, CA:FALSE
keyUsage               = critical, digitalSignature
extendedKeyUsage       = clientAuth
subjectKeyIdentifier   = hash
authorityKeyIdentifier = keyid:always
authorityInfoAccess    = OCSP;URI:http://ocsp.combelune.example/, caIssuers;URI:http://pki.combelune.example/emettrice-e1.crt
crlDistributionPoints  = URI:http://pki.combelune.example/emettrice-e1.crl
FIN
root@srv-ac:~/emettrice# wc -l emettrice.cnf
40 emettrice.cnf
```

Il ressemble à celui de la racine, avec des différences qui comptent :

- `rand_serial = yes` : un numéro de série au hasard à chaque certificat, sans fichier `serial` à tenir ;
- `default_days = 90` et `default_crl_days = 7` : on vit au rythme du trimestre, et la liste des révoqués se republie chaque semaine ;
- `copy_extensions = copy` : on **recopie** les extensions présentes dans la demande… sauf celles que notre profil impose déjà ;
- `unique_subject = no` : deux certificats peuvent porter le même nom. Indispensable pour renouveler **avant** la fin de l'ancien ;
- deux profils, `serveur` et `personne`, qui ne diffèrent que par une ligne : `serverAuth` ou `clientAuth`.

::: warning
`copy_extensions = copy` est commode, puisque chaque serveur donne ses propres noms, et dangereux pour la même raison : **les noms demandés sont recopiés sans discussion**. Le contrôle, c'est vous. Si une demande pour la boutique contient aussi `DNS:banque.example`, le logiciel signera de bon cœur. Il existe aussi `copyall`, qui recopie tout, y compris ce que le profil voulait imposer. Ne l'utilisez jamais.
:::

### Premier client : la boutique

Inès fabrique sa clé et sa demande, sur `SRV-WEB`, là où elles serviront :

```console
root@srv-web:~# mkdir -p -m 700 /root/tls && cd /root/tls
root@srv-web:~/tls# umask 077
root@srv-web:~/tls# openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout boutique.key -out boutique.csr -subj '/C=FR/O=Fruitiere de Combelune/CN=boutique.combelune.example' -addext 'subjectAltName=DNS:boutique.combelune.example,DNS:srv-web.combelune.example'
-----
root@srv-web:~/tls# ls -l
total 8
-rw------- 1 root root 558 Jan  5 08:00 boutique.csr
-rw------- 1 root root 241 Jan  5 08:00 boutique.key
```

`-noenc` : la clé n'est pas protégée par une phrase. Un serveur Web doit pouvoir redémarrer à trois heures du matin sans que quelqu'un vienne la taper. Elle est donc protégée par les droits du fichier, `-rw-------`, et par la courte durée du certificat.

La demande voyage en passant par votre poste :

```console
root@pc-admin:~/atelier# cd /root/atelier
root@pc-admin:~/atelier# scp root@srv-web:/root/tls/boutique.csr .
boutique.csr                                 100%  558     0.5KB/s   00:00
root@pc-admin:~/atelier# scp boutique.csr root@srv-ac:/root/emettrice/
boutique.csr                                 100%  558     0.5KB/s   00:00
```

Au guichet, on lit **avant** de signer :

```console
root@srv-ac:~/emettrice# openssl req -in boutique.csr -noout -verify -subject
subject=C = FR, O = Fruitiere de Combelune, CN = boutique.combelune.example
Certificate request self-signature verify OK
root@srv-ac:~/emettrice# openssl req -in boutique.csr -noout -text | grep -A 1 "Alternative Name"
                X509v3 Subject Alternative Name:
                    DNS:boutique.combelune.example, DNS:srv-web.combelune.example
```

Les deux noms sont chez nous, la demande vient bien d'Inès (vous lui avez téléphoné). On signe :

```console
root@srv-ac:~/emettrice# openssl ca -config emettrice.cnf -extensions serveur -in boutique.csr -out boutique.crt -notext
Using configuration from emettrice.cnf
Enter pass phrase for /root/emettrice/private/emettrice.key:
Check that the request matches the signature
Signature ok
The Subject's Distinguished Name is as follows
countryName           :PRINTABLE:'FR'
organizationName      :ASN.1 12:'Fruitiere de Combelune'
commonName            :ASN.1 12:'boutique.combelune.example'
Certificate is to be certified until Apr  5 08:00:03 2027 GMT (90 days)
Sign the certificate? [y/n]:y

1 out of 1 certificate requests certified, commit? [y/n]y
Write out database with 1 new entries
Database updated
```

Quatre-vingt-dix jours, jusqu'au 5 avril. Et on vérifie :

```console
root@srv-ac:~/emettrice# openssl verify -CAfile racine.crt boutique.crt
C = FR, O = Fruitiere de Combelune, CN = boutique.combelune.example
error 20 at 0 depth lookup: unable to get local issuer certificate
error boutique.crt: verification failed
root@srv-ac:~/emettrice# openssl verify -CAfile racine.crt -untrusted emettrice.crt boutique.crt
boutique.crt: OK
```

La première vérification **échoue**, et c'est très instructif. On a donné la racine et le certificat de la boutique, mais il manque le maillon du milieu : personne ne peut relier l'un à l'autre. `unable to get local issuer certificate` signifie, en français, « je ne trouve pas celui qui a signé ceci ».

La seconde réussit. `-untrusted emettrice.crt` ne veut pas dire « voici un certificat louche », mais « voici un maillon ; je ne te demande pas de lui faire confiance, seulement de t'en servir pour remonter jusqu'à la racine ».

::: remember
Gardez ce message en mémoire. `unable to get local issuer certificate` est **l'erreur la plus fréquente de toute la PKI**, et neuf fois sur dix, elle veut dire « il manque l'intermédiaire ».
:::

### Deux clients moins recommandables

Un guichet se juge aux demandes qu'il refuse. En voici deux :

```console
root@srv-web:~/tls# openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout /tmp/chef.key -out chef.csr -subj '/C=FR/O=Fruitiere de Combelune/CN=Petit chef' -addext 'basicConstraints=critical,CA:TRUE' -addext 'subjectAltName=DNS:chef.combelune.example'
-----
root@srv-web:~/tls# openssl req -new -key /tmp/chef.key -out voisin.csr -subj '/C=FR/O=Fromagerie du Voisin/CN=voisin.example'
root@srv-web:~/tls# ls *.csr
boutique.csr  chef.csr	voisin.csr
```

Le premier, *Petit chef*, glisse dans sa demande un `basicConstraints` avec `CA:TRUE` : il aimerait bien devenir autorité, tant qu'à faire. Le second appartient à la fromagerie d'à côté.

```console
root@pc-admin:~/atelier# scp root@srv-web:/root/tls/chef.csr root@srv-web:/root/tls/voisin.csr .
chef.csr                                     100%  513     0.5KB/s   00:00
voisin.csr                                   100%  420     0.4KB/s   00:00
root@pc-admin:~/atelier# scp chef.csr voisin.csr root@srv-ac:/root/emettrice/
chef.csr                                     100%  513     0.5KB/s   00:00
voisin.csr                                   100%  420     0.4KB/s   00:00
```

Commençons par le voisin :

```console
root@srv-ac:~/emettrice# openssl ca -config emettrice.cnf -extensions serveur -in voisin.csr -out voisin.crt -notext -batch
Using configuration from emettrice.cnf
Enter pass phrase for /root/emettrice/private/emettrice.key:
Check that the request matches the signature
Signature ok
The Subject's Distinguished Name is as follows
countryName           :PRINTABLE:'FR'
organizationName      :ASN.1 12:'Fromagerie du Voisin'
commonName            :ASN.1 12:'voisin.example'
The organizationName field is different between
CA certificate (Fruitiere de Combelune) and the request (Fromagerie du Voisin)
```

Refusé. L'organisation n'est pas la nôtre, et la politique disait `match`. `-batch` supprime les questions, mais pas les règles.

Au tour du petit chef :

```console
root@srv-ac:~/emettrice# openssl ca -config emettrice.cnf -extensions serveur -in chef.csr -out chef.crt -notext -batch
Using configuration from emettrice.cnf
Enter pass phrase for /root/emettrice/private/emettrice.key:
Check that the request matches the signature
Signature ok
The Subject's Distinguished Name is as follows
countryName           :PRINTABLE:'FR'
organizationName      :ASN.1 12:'Fruitiere de Combelune'
commonName            :ASN.1 12:'Petit chef'
Certificate is to be certified until Apr  5 08:00:03 2027 GMT (90 days)

Write out database with 1 new entries
Database updated
root@srv-ac:~/emettrice# openssl x509 -in chef.crt -noout -subject -ext basicConstraints
subject=C = FR, O = Fruitiere de Combelune, CN = Petit chef
X509v3 Basic Constraints: critical
    CA:FALSE
```

Celui-ci est signé… mais regardez la dernière ligne : `CA:FALSE`. Il a demandé une couronne, il a reçu un badge. Notre profil imposait `basicConstraints`, et avec `copy` c'est **le profil qui gagne**. Si nous avions oublié cette ligne dans `[ serveur ]`, ou écrit `copyall`, le petit chef pourrait à présent fabriquer des certificats au nom de la boutique.

::: question
Mais il a quand même un certificat, alors qu'il n'aurait dû en avoir aucun !
:::

Vous avez raison, et c'est de votre faute : vous avez signé en `-batch`, sans lire. Le règlement limite les dégâts, il ne remplace pas la lecture. Nous nous occuperons du cas de *Petit chef* au chapitre 23.

### Le registre

```console
root@srv-ac:~/emettrice# cat index.txt
V	270405080003Z		23C0C6A10E8A99F96ABACBF3FC5C725E9C0BF665	unknown	/C=FR/O=Fruitiere de Combelune/CN=boutique.combelune.example
V	270405080003Z		33FF4D8E9D902B8A4BCBE1F1E2AE496D3EE12D7A	unknown	/C=FR/O=Fruitiere de Combelune/CN=Petit chef
```

Deux lignes. Le voisin n'y figure pas : ce qui est refusé n'est pas inscrit. Tout ce que cette autorité a signé, et tout ce qu'elle signera, est dans ce fichier. S'il est perdu, on ne sait plus rien révoquer. **Sauvegardez-le avec autant de soin que la clé.**

::: summary
- L'émettrice a son propre règlement, avec un **profil par métier**. Le profil impose les droits, la demande ne fournit que le nom et la clé.
- `copy_extensions = copy` recopie les noms demandés : quelqu'un doit les **lire**.
- `unable to get local issuer certificate` = il manque un maillon. `-untrusted` le fournit.
- La politique refuse les noms étrangers, le profil rabaisse les ambitieux.
- Le registre `index.txt` se sauvegarde comme la clé.
:::
