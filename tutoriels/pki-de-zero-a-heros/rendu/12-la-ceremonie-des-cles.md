## La cérémonie des clés

Mardi, huit heures, dans la cave. Il y fait onze degrés. Sur une table en bois, entre deux rangées de meules, un ordinateur portable sans carte réseau active. Autour : Blanche, Anselme, vous, et Inès qui tient le procès-verbal.

Ce qui va se passer s'appelle une **cérémonie des clés**. Le mot fait sourire. Il est exact : on fabrique devant témoins, en suivant un script écrit à l'avance, un objet unique que l'on ne refera pas avant quinze ans. Si quelqu'un demande un jour « qui me dit que vous n'avez pas gardé une copie de la clé ? », la réponse sera le procès-verbal, avec quatre signatures.

### Vérifier la pièce

Première ligne du script : l'heure, et l'absence de réseau. Sur `AC-RACINE` :

```console
root@ac-racine:~# date
Tue Jan  5 08:00:03 UTC 2027
root@ac-racine:~# ip -br link show eth0
eth0             DOWN           02:00:00:00:00:69 <NO-CARRIER,BROADCAST,UP,MULTICAST>
```

L'heure compte. Une machine éteinte pendant des mois dérive, et la date sera gravée dans le certificat. Une racine datée de demain serait refusée partout aujourd'hui.

### Le bureau de l'autorité

```console
root@ac-racine:~# umask 077
root@ac-racine:~# mkdir -p /root/racine/private /root/racine/emis
root@ac-racine:~# cd /root/racine
root@ac-racine:~/racine# touch index.txt
root@ac-racine:~/racine# openssl rand -hex 16 > serial
root@ac-racine:~/racine# echo 01 > crlnumber
root@ac-racine:~/racine# ls -l
total 16
-rw------- 1 root root    3 Jan  5 08:00 crlnumber
drwx------ 2 root root 4096 Jan  5 08:00 emis
-rw------- 1 root root    0 Jan  5 08:00 index.txt
drwx------ 2 root root 4096 Jan  5 08:00 private
-rw------- 1 root root   33 Jan  5 08:00 serial
```

`umask 077` d'abord : à partir de maintenant, tout ce que nous créons n'est lisible que par `root`. Puis les outils du greffier :

- `index.txt` : le **registre**. Vide, pour l'instant ;
- `serial` : le prochain numéro de série, ici 16 octets tirés au hasard ;
- `crlnumber` : le numéro de la prochaine liste de révocation ;
- `private/` : la clé ;
- `emis/` : une copie de tout ce qui a été signé.

::: info
Si la première lettre du nombre tiré est élevée, `openssl` ajoutera un octet `00` devant le numéro : un numéro de série doit être positif. Rien à faire, il s'en occupe.
:::

### Le règlement

```console
root@ac-racine:~/racine# cat > racine.cnf <<'FIN'
[ ca ]
default_ca = racine

[ racine ]
dir              = /root/racine
database         = $dir/index.txt
serial           = $dir/serial
crlnumber        = $dir/crlnumber
new_certs_dir    = $dir/emis
certificate      = $dir/racine.crt
private_key      = $dir/private/racine.key
default_md       = sha384
default_crl_days = 180
policy           = politique

[ politique ]
countryName      = match
organizationName = match
commonName       = supplied

[ req ]
prompt             = no
distinguished_name = nom_racine

[ nom_racine ]
C  = FR
O  = Fruitiere de Combelune
CN = Combelune Racine R1

[ v3_racine ]
basicConstraints     = critical, CA:TRUE
keyUsage             = critical, keyCertSign, cRLSign
subjectKeyIdentifier = hash

[ v3_emettrice ]
basicConstraints       = critical, CA:TRUE, pathlen:0
keyUsage               = critical, digitalSignature, keyCertSign, cRLSign
subjectKeyIdentifier   = hash
authorityKeyIdentifier = keyid:always
authorityInfoAccess    = caIssuers;URI:http://pki.combelune.example/racine-r1.crt
crlDistributionPoints  = URI:http://pki.combelune.example/racine-r1.crl
FIN
root@ac-racine:~/racine# wc -l racine.cnf
41 racine.cnf
```

Quarante et une lignes, et pas une de trop. Lisons-les comme un notaire.

`[ racine ]` dit où sont les choses, avec quelle fonction de hachage on signe (`sha384`, assortie à P-384), et que la liste de révocation de la racine vaut **180 jours**. Il faudra donc rouvrir ce coffre tous les cinq mois environ, pour publier une liste neuve avant la fin de l'ancienne. Inscrivez-le dans l'agenda de quelqu'un, tout de suite.

`[ politique ]` dit ce que l'on exige du **nom** des demandeurs. `match` : même pays, même organisation que nous. `supplied` : un `CN`, peu importe lequel, mais il en faut un.

`[ v3_racine ]` est le profil de la racine elle-même : autorité, qui signe des certificats et des listes. Rien d'autre.

`[ v3_emettrice ]` est le profil que la racine **donnera** à l'émettrice. Deux lignes à repérer :

- `pathlen:0` : tu es une autorité, mais tu ne peux pas en créer d'autres. L'émettrice signera des serveurs et des gens, jamais une sous-émettrice ;
- les deux adresses en `pki.combelune.example`, où l'on trouvera le certificat de la racine et sa liste de révocation. Cette adresse n'existe pas encore. Elle existera au chapitre 15.

### La clé

Le moment solennel. Blanche tape la première moitié de la phrase, `Les sonnailles de juin`, Anselme tape une espace et la seconde, `montent a la combe`. Chacun détourne les yeux pendant le tour de l'autre. Puis ils recommencent, pour confirmer.

```console
root@ac-racine:~/racine# openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-384 -aes-256-cbc -out private/racine.key
Enter PEM pass phrase:
Verifying - Enter PEM pass phrase:
root@ac-racine:~/racine# ls -l private
total 4
-rw------- 1 root root 464 Jan  5 08:00 racine.key
root@ac-racine:~/racine# head -n 1 private/racine.key
-----BEGIN ENCRYPTED PRIVATE KEY-----
```

`-aes-256-cbc` chiffre la clé privée avec la phrase. La première ligne du fichier le confirme : `ENCRYPTED PRIVATE KEY`. Celui qui volerait l'ordinateur aurait encore une phrase de quarante et un caractères à deviner.

::: warning
Rien ne s'affiche pendant que l'on tape une phrase secrète, pas même des étoiles. C'est normal. Dans le laboratoire, la phrase complète est :
`Les sonnailles de juin montent a la combe`
Pas d'accent : le jour où il faudra la taper sur un clavier inconnu, vous me remercierez.
:::

### Le certificat racine

```console
root@ac-racine:~/racine# openssl req -x509 -new -config racine.cnf -extensions v3_racine -key private/racine.key -sha384 -days 7300 -out racine.crt
Enter pass phrase for private/racine.key:
```

`-x509` : auto-signé. `-extensions v3_racine` : avec le bon profil. `-days 7300` : vingt ans. La racine se signe elle-même, parce qu'il n'y a personne au-dessus.

```console
root@ac-racine:~/racine# openssl x509 -in racine.crt -noout -subject -issuer -dates -ext basicConstraints,keyUsage
subject=C = FR, O = Fruitiere de Combelune, CN = Combelune Racine R1
issuer=C = FR, O = Fruitiere de Combelune, CN = Combelune Racine R1
notBefore=Jan  5 08:00:03 2027 GMT
notAfter=Dec 31 08:00:03 2046 GMT
X509v3 Basic Constraints: critical
    CA:TRUE
X509v3 Key Usage: critical
    Certificate Sign, CRL Sign
```

Titulaire et émetteur identiques, `CA:TRUE`, `Certificate Sign, CRL Sign`. Et une date de fin en décembre 2046. Le stagiaire qui la renouvellera va encore à l'école maternelle.

### L'empreinte, la seule chose qui sort de la cave

```console
root@ac-racine:~/racine# openssl x509 -in racine.crt -noout -fingerprint -sha256
sha256 Fingerprint=0B:D9:E2:65:B1:62:CC:A3:D3:E9:60:F9:23:E0:7C:5E:B4:C0:45:E7:D4:35:43:9E:27:8A:12:F1:C0:EC:34:24
```

Inès **recopie cette ligne à la main** dans le procès-verbal. Blanche la relit à voix haute, Anselme suit du doigt. Tout le monde signe.

::: question
Pourquoi à la main, à l'heure du presse-papiers ?
:::

Souvenez-vous du chapitre 6. Le certificat racine va voyager par le réseau, par des chemins où un faussaire peut le remplacer. L'empreinte écrite sur du papier est l'**autre chemin**. Quand quelqu'un installera la racine, il comparera avec le papier. Le faussaire peut fabriquer un certificat au même nom ; il ne peut pas lui donner la même empreinte.

Cette ligne vaut toute la suite du livre.

### Le procès-verbal

Une cérémonie se termine par des papiers. Voici ce que contient celui de Combelune :

| Rubrique | Contenu |
| --- | --- |
| Date, lieu, présents | 5 janvier 2027, la cave, quatre noms |
| Machine | modèle, numéro de série, aucune connexion |
| Déroulé | chaque commande, cochée au fur et à mesure |
| Résultat | nom, dates, **empreinte SHA-256** |
| Sauvegardes | deux clés USB chiffrées, sous enveloppe scellée, dans **deux lieux différents** |
| Prochaine ouverture | avant l'expiration de la liste de révocation |

Deux lieux différents, parce que les caves brûlent aussi. Et une sauvegarde de clé ne vaut que si on l'a relue une fois : Blanche ouvre l'une des clés USB, relit la clé, et referme.

::: remember
On ne vole pas une clé qui n'est pas sur le réseau, on ne perd pas une clé qui a deux sauvegardes, et on ne conteste pas une clé qui a un procès-verbal.
:::

::: summary
- La racine naît sur une machine **hors ligne**, devant témoins, en suivant un script écrit.
- Sa clé est chiffrée par une phrase que **personne ne connaît en entier**.
- Le certificat racine est auto-signé, `CA:TRUE`, avec les seuls droits de signer des certificats et des listes.
- Son **empreinte** est recopiée sur papier : c'est elle, et non le fichier, qui fonde la confiance.
- `openssl genpkey … -aes-256-cbc` fabrique une clé chiffrée, `openssl req -x509 -config … -extensions …` un certificat racine.
:::
