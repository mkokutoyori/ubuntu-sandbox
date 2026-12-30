## Les formats : le bal des extensions de fichiers

`.pem`, `.crt`, `.cer`, `.der`, `.key`, `.p12`, `.pfx`, `.p7b`, `.csr`. C'est ici que la plupart des gens abandonnent la PKI, en général un vendredi, devant une interface d'administration qui répond « format invalide ».

Il n'y a pourtant que **deux écritures** et **trois sortes de boîtes**.

### Deux écritures : DER et PEM

{{step:ch10-der}}

Le même certificat, écrit de deux façons :

- **DER**, l'écriture binaire. Compacte, un peu plus de cinq cents octets. Illisible dans un terminal.
- **PEM**, l'écriture en texte. Le même contenu, traduit en lettres (*base64*) et encadré par `-----BEGIN…-----` et `-----END…-----`. On peut le coller dans un courriel, ou dans un terminal, comme nous le ferons sans cesse.

Prouvons que c'est bien la même chose. Enlevons les deux lignes de décor et décodons :

{{step:ch10-base64}}

`identiques`, octet pour octet.

::: info
Le DER est une suite de « type, longueur, valeur ». Relisez le début du vidage : `30` annonce une séquence, `82` annonce que sa longueur tient sur les deux octets suivants, et ces deux octets la donnent en hexadécimal. Faites le calcul avec `echo $((0x…))` : ajoutez les 4 octets d'en-tête, et vous retrouvez la taille exacte du fichier affichée plus haut. (La vôtre diffère peut-être d'un octet ou deux : la signature, souvenez-vous, n'a pas toujours la même longueur.) Le langage qui décrit ces structures s'appelle **ASN.1** ; `openssl asn1parse` les déplie, si un jour vous avez de l'insomnie.
:::

::: warning
**L'extension du fichier ne dit rien.** Un `.crt` peut être en PEM ou en DER, un `.cer` aussi. Le test infaillible : ouvrez-le avec `head -c 30`. Si vous lisez `-----BEGIN`, c'est du PEM. Si le terminal fait un bruit de fax, c'est du DER.
:::

### Les clés

{{step:ch10-cles}}

La première ligne du fichier dit tout :

| En-tête | Contenu |
| --- | --- |
| `BEGIN PRIVATE KEY` | clé privée, format moderne (PKCS#8), en clair |
| `BEGIN ENCRYPTED PRIVATE KEY` | la même, protégée par un mot de passe |
| `BEGIN EC PRIVATE KEY` | clé à courbe elliptique, ancien format |
| `BEGIN RSA PRIVATE KEY` | clé RSA, ancien format |
| `BEGIN PUBLIC KEY` | clé publique |
| `BEGIN CERTIFICATE` | certificat |
| `BEGIN CERTIFICATE REQUEST` | demande de certificat |
| `BEGIN X509 CRL` | liste de révocation |

Si un logiciel refuse votre clé, c'est neuf fois sur dix qu'il attend l'ancien format, ou l'inverse. Les commandes ci-dessus passent de l'un à l'autre.

### Trois boîtes : un, plusieurs, tout

**Une boîte simple** : un fichier, un objet. C'est le PEM ou le DER.

**La boîte à plusieurs certificats, sans clé** : `.p7b`, ou PKCS#7. Windows et Java l'aiment beaucoup :

{{step:ch10-p7b}}

**Le coffre-fort de voyage** : `.p12`, alias `.pfx` sous Windows, de son vrai nom PKCS#12. Il contient le certificat, la chaîne, **et la clé privée**, le tout protégé par un mot de passe. C'est lui que l'on donne à une personne pour qu'elle l'installe sur son poste :

{{step:ch10-p12}}

`Certificate bag` : le certificat est dedans. `Shrouded Keybag` : la clé aussi, voilée. `MAC` : un contrôle d'intégrité, qui sert au passage à dire que le mot de passe est faux.

::: warning
Un `.p12` contient une clé privée. Le mot de passe et le fichier ne voyagent **jamais** par le même chemin. Le fichier par courriel et le mot de passe dans le même courriel, cela s'appelle une clé privée en clair.
:::

Et le plus simple des paquets : plusieurs certificats en PEM, **collés à la suite** dans un même fichier texte. Nginx, Apache et la plupart des serveurs Linux attendent cela. `cat a.crt b.crt > les-deux.pem`, et c'est fait. L'ordre compte ; nous y reviendrons au chapitre 17.

### La question qui sauve des soirées : cette clé va-t-elle avec ce certificat ?

On retrouve toujours, un jour, un dossier avec `serveur.key`, `serveur-new.key`, `serveur2.key` et un seul certificat. Laquelle est la bonne ? Comparons les clés **publiques** :

{{step:ch10-la-paire}}

La première empreinte vient du certificat, les deux autres des clés privées. Les deux premières sont égales : `etal.key` est la bonne. La troisième est une étrangère.

Notez cette astuce sur un papier. Vous vous en servirez dans l'année, et ce jour-là vous passerez pour un magicien.

### À vous de jouer

Un prestataire est parti en laissant un dossier. Cinq fichiers, aucun nom parlant :

{{step:ch10-mystere}}

Dites ce que contient chacun, lequel il faut mettre sous clé tout de suite, et s'il y a dans le tas une clé qui va avec un certificat. Le mot de passe du prestataire était `Reblochon-non-merci`.

Premier regard, sans rien ouvrir :

{{step:ch10-regarder}}

Trois fichiers se présentent d'eux-mêmes. Les deux autres commencent par `3082`, donc par une séquence DER. La suite les sépare : dans `un`, une seconde séquence s'ouvre aussitôt, comme dans tout certificat. Dans `deux`, on trouve `0201`, un petit nombre entier : c'est le numéro de version par lequel commence un `.p12`. Vérifions :

{{step:ch10-ouvrir}}

`un` est le certificat de l'étal, `cinq` est sa clé, puisque les deux empreintes sont égales. `deux` est le coffre de voyage, clé comprise. `trois` et `quatre` n'ont rien de secret. Il faut donc protéger `deux` et `cinq`, et changer leur mot de passe : le prestataire le connaît.

::: summary
- Deux écritures : **DER** (binaire) et **PEM** (texte encadré). Même contenu.
- L'extension du fichier ne prouve rien : regardez la première ligne.
- `.p7b` : plusieurs certificats, sans clé. `.p12`/`.pfx` : certificat, chaîne **et clé privée**, sous mot de passe.
- Un certificat et une clé vont ensemble s'ils ont la **même clé publique** : `openssl x509 -pubkey` d'un côté, `openssl pkey -pubout` de l'autre.
:::
