## Les petites lignes du contrat

Un permis de conduire ne dit pas seulement qui vous êtes. Il dit ce que vous avez le droit de conduire. Si vous arrivez avec un permis moto au volant d'un autocar, le nom est exact, la photo ressemble, et le gendarme n'est pas content.

Les **extensions** sont les catégories du permis.

### Fabriquer un certificat sur mesure

Pour choisir ses extensions, le plus propre est d'écrire un petit fichier de configuration. C'est le format que nous utiliserons dans tout le livre, autant le rencontrer sur un exemple court. Combelune tient un étal au marché, avec une caisse connectée :

```console
root@pc-admin:~/atelier# cat > etal.cnf <<'FIN'
[ req ]
prompt             = no
distinguished_name = titulaire
x509_extensions    = plaque

[ titulaire ]
C  = FR
O  = Fruitiere de Combelune
CN = Etal du marche

[ plaque ]
basicConstraints = critical, CA:FALSE
keyUsage         = critical, digitalSignature
extendedKeyUsage = serverAuth
subjectAltName   = DNS:etal.combelune.example, DNS:*.marches.combelune.example, IP:192.168.50.10
FIN
root@pc-admin:~/atelier# openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout etal.key -out etal.crt -days 90 -config etal.cnf
-----
```

Le fichier est découpé en sections entre crochets. `[ req ]` est le point d'entrée : il dit où trouver le nom (`titulaire`) et où trouver les extensions (`plaque`). `prompt = no` évite que `openssl` nous pose les questions une par une.

Relisons ce qui est entré dans le certificat :

```console
root@pc-admin:~/atelier# openssl x509 -in etal.crt -noout -ext basicConstraints,keyUsage,extendedKeyUsage,subjectAltName
X509v3 Basic Constraints: critical
    CA:FALSE
X509v3 Key Usage: critical
    Digital Signature
X509v3 Extended Key Usage:
    TLS Web Server Authentication
X509v3 Subject Alternative Name:
    DNS:etal.combelune.example, DNS:*.marches.combelune.example, IP Address:192.168.50.10
```

### Les quatre qui comptent

**`basicConstraints`** répond à une seule question : ce certificat a-t-il le droit d'en **signer d'autres** ? `CA:FALSE`, non. `CA:TRUE`, oui. On peut ajouter `pathlen:0`, qui veut dire « oui, mais pas de signer d'autres autorités ».

C'est la ligne la plus importante de toute la PKI. Sans elle, le titulaire de n'importe quel certificat, même celui de l'étal du marché, pourrait en fabriquer un pour votre banque. En 2002, on s'est aperçu qu'Internet Explorer oubliait de la vérifier. L'iPhone a refait la même erreur en 2011.

**`keyUsage`** dit quels **gestes** la clé a le droit de faire :

| Valeur | Geste permis |
| --- | --- |
| `digitalSignature` | signer des données (dont la poignée de main TLS) |
| `keyEncipherment` | recevoir une clé de session chiffrée (vieux TLS avec RSA) |
| `keyAgreement` | faire un échange Diffie-Hellman |
| `keyCertSign` | signer des **certificats** |
| `cRLSign` | signer des **listes de révocation** |

**`extendedKeyUsage`** dit dans quel **métier** : `serverAuth` pour un serveur Web, `clientAuth` pour une personne ou une machine qui se connecte, `emailProtection` pour le courrier, `codeSigning` pour les logiciels, `timeStamping` pour dater.

**`subjectAltName`** donne les noms et adresses couverts. Le chapitre suivant lui est consacré.

`openssl` sait résumer tout cela en une question simple, « à quoi ce certificat peut-il servir ? » :

```console
root@pc-admin:~/atelier# openssl x509 -in etal.crt -noout -purpose | head -n 8
Certificate purposes:
SSL client : No
SSL client CA : No
SSL server : Yes
SSL server CA : No
Netscape SSL server : No
Netscape SSL server CA : No
S/MIME signing : No
```

Serveur, oui. Client, non. Autorité, non. Exactement ce que nous avions écrit.

### Critique, ou pas

Devant certaines extensions, il y a le mot `critical`. Il ne veut pas dire « important », il veut dire :

> Si tu ne comprends pas cette ligne, **refuse** le certificat.

Une extension non critique que l'on ne comprend pas peut être ignorée. Vérifions, en inventant une extension que personne ne connaît :

```console
root@pc-admin:~/atelier# openssl req -x509 -key etal.key -out etrange.crt -subj '/CN=Etrange' -addext '1.2.3.4=critical,ASN1:UTF8String:pleine lune uniquement'
root@pc-admin:~/atelier# openssl verify -CAfile etrange.crt etrange.crt
CN = Etrange
error 34 at 0 depth lookup: unhandled critical extension
error etrange.crt: verification failed
root@pc-admin:~/atelier# openssl verify -ignore_critical -CAfile etrange.crt etrange.crt
etrange.crt: OK
```

`unhandled critical extension` : `openssl` ne sait pas ce que « pleine lune uniquement » veut dire, et il fait ce qu'on lui demande, il refuse. L'option `-ignore_critical` le force à fermer les yeux ; elle existe pour les expériences, pas pour la production.

C'est une très belle idée. Elle permet d'ajouter des règles **vingt ans après** l'invention du format, en garantissant que les vieux logiciels ne feront pas semblant de les respecter.

Dans nos propres certificats, `basicConstraints` et `keyUsage` seront critiques. `subjectAltName` et `extendedKeyUsage`, d'ordinaire, ne le sont pas : tous les logiciels sérieux les connaissent, et l'habitude est ainsi. Un seul métier fait exception, l'horodatage, et nous le verrons au chapitre 31.

### Les autres petites lignes

Vous en rencontrerez quatre autres dans nos certificats. Je vous les présente, elles serviront plus tard :

| Extension | À quoi elle sert | Où nous la verrons |
| --- | --- | --- |
| `subjectKeyIdentifier` | l'empreinte de **ma** clé | chapitre 27 |
| `authorityKeyIdentifier` | l'empreinte de la clé de **mon émetteur** | chapitre 27 |
| `crlDistributionPoints` | où télécharger la liste des révoqués | chapitre 23 |
| `authorityInfoAccess` | où trouver le certificat de mon émetteur, et où demander « est-il encore valable ? » | chapitres 18 et 24 |

::: remember
Un certificat ne dit pas « faites-moi confiance ». Il dit « faites-moi confiance **pour ceci** ». Un certificat bien fait donne le moins de droits possible : juste son métier, et rien d'autre.
:::

::: summary
- Les **extensions** disent ce qu'un certificat a le droit de faire.
- `basicConstraints` : a-t-il le droit d'en signer d'autres ? `CA:FALSE` pour tous les serveurs et toutes les personnes.
- `keyUsage` : quels gestes. `extendedKeyUsage` : quel métier. `subjectAltName` : pour quels noms.
- `critical` : « si tu ne me comprends pas, refuse ».
- `openssl x509 -noout -purpose` résume les droits, `-ext nom1,nom2` affiche les extensions choisies.
:::
