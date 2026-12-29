# Partie 6 : Valider comme une machine {.part}

::: part-intro
Jusqu'ici, nous avons surtout **fabriqué**. Passons de l'autre côté du comptoir. Un inconnu tend un certificat, et un programme a une milliseconde pour dire oui ou non. Que regarde-t-il, et dans quel ordre ? Celui qui sait répondre ne craint plus aucun message d'erreur.
:::

## Remonter la chaîne

« Vérifier la signature », disions-nous au chapitre 5. C'est vrai, et c'est la partie facile. Un client reçoit un certificat, quelques autres en vrac, et possède ses racines. Il doit d'abord **construire un chemin**, puis **juger chaque maillon**.

### Trouver le bon parent

Dans le certificat de la boutique, il est écrit « émis par Combelune Emettrice E1 ». Un nom. Or rien n'empêche deux autorités de porter le même nom, et le Faussaire ne s'en privera pas. Les certificats portent donc aussi l'empreinte des clés :

{{step:ch27-maillons}}

Lisez en escalier. L'identifiant d'**autorité** de la boutique est l'identifiant de **sujet** de l'émettrice. Celui de l'autorité de l'émettrice est celui de la racine. Des pièces de puzzle. La racine n'a pas de parent : elle n'en montre pas.

`openssl` peut nous dire le chemin qu'il a trouvé :

{{step:ch27-chaine}}

Le mot `untrusted` n'est pas une insulte. Il veut dire : « celui-ci m'a été fourni, je ne le crois pas sur parole ». Seule la dernière ligne ne l'a pas : la racine vient de **chez nous**.

::: info
`-no-CApath` demande à `openssl` d'oublier le magasin de la machine, où notre racine est installée depuis le chapitre 16. Sans cela, il irait la chercher là, et nos expériences ne prouveraient rien.
:::

### L'homonyme

Le Faussaire fabrique une autorité du même nom, à la lettre près :

{{step:ch27-homonyme}}

Le nom convient, la clé non. Avec une version plus récente d'`openssl`, vous lirez plutôt `error 20 … unable to get local issuer certificate` : elle écarte l'homonyme en silence, et se plaint de n'avoir trouvé personne. Le refus est le même.

::: warning
Cet identifiant sert à **trouver**, pas à **prouver**. Le Faussaire peut recopier l'empreinte de notre clé dans son certificat : il sera choisi, puis la signature ne correspondra pas. C'est elle qui juge, toujours.
:::

### Juger, maillon par maillon

Le chemin est trouvé. Commence l'interrogatoire. Essayons de faire échouer chaque question, l'une après l'autre.

**La signature est-elle bonne ?** Changeons le dernier octet du certificat :

{{step:ch27-abime}}

**Sommes-nous dans les dates ?** Projetons-nous en 2028 :

{{step:ch27-dates}}

`-attime` est un bon ami. « Le site marchera-t-il encore dans trente jours ? » se demande ainsi, sans toucher à l'horloge.

**Est-ce le bon métier ?** Un certificat de serveur présenté comme carte de personne :

{{step:ch27-metier}}

**Est-ce le bon nom ?**

{{step:ch27-nom}}

::: remember
Regardez bien : sans `-verify_hostname`, `openssl verify` ne vérifie **aucun nom**. Il ne peut pas deviner à qui vous vouliez parler. Un programme écrit trop vite oublie de le dire à sa bibliothèque, et accepte alors le certificat de *n'importe quel* site valable, présenté par n'importe qui. C'est un trou de sécurité classique, et il ne fait aucun bruit.
:::

Trois autres questions sont posées aux **autorités** du chemin, et elles seules :

- es-tu une autorité ? (`CA:TRUE`) ;
- as-tu le droit de signer des certificats ? (`keyCertSign`) ;
- as-tu une descendance trop longue, ou des noms interdits ? C'est le chapitre suivant.

La toute première est vitale. Sans elle, le propriétaire de n'importe quel certificat de serveur pourrait en signer d'autres. En 2002, un chercheur, Moxie Marlinspike, montra qu'Internet Explorer oubliait de la poser.

### Où s'arrête-t-on ?

{{step:ch27-ancre}}

Premier essai : l'émettrice est dans notre fichier de confiance, mais `openssl` continue de monter et ne trouve plus personne. Il veut finir sur un certificat auto-signé. Second essai, avec `-partial_chain` : on s'arrête dès qu'un maillon est à nous.

L'endroit où l'on s'arrête s'appelle l'**ancre de confiance**. La norme (RFC 5280) dit simplement que c'est une clé et un nom, connus d'avance, par un autre chemin. Elle ne dit pas qu'elle doit être auto-signée. C'est une habitude, pas une loi, et tous les logiciels n'ont pas la même : retenez-le le jour où deux machines ne sont pas d'accord.

### La liste complète

| Question | Pour qui | Si non |
| --- | --- | --- |
| Y a-t-il un chemin jusqu'à une ancre ? | tous | `unable to get … issuer` (2, 20) |
| La signature est-elle bonne ? | tous | `certificate signature failure` (7) |
| Est-on dans les dates ? | tous | `expired`, `not yet valid` (10, 9) |
| Est-il révoqué ? | tous, **si on le demande** | `revoked` (23) |
| Le métier convient-il ? | la feuille | `unsupported certificate purpose` (26) |
| Le nom est-il le bon ? | la feuille, **si on le demande** | `hostname mismatch` (62) |
| Est-ce une autorité ? | les parents | `invalid CA certificate` (79) |
| Longueur et noms respectés ? | tout le chemin | 25, 47, 48 |
| Une extension critique est-elle inconnue ? | tous | `unhandled critical extension` (34) |

::: summary
- Valider, c'est **construire un chemin** jusqu'à une ancre, puis **juger** chaque maillon.
- SKI et AKI, les empreintes de clés, relient les maillons. Ils aident à choisir ; seule la signature prouve.
- Deux questions ne sont posées que si on les demande : la **révocation** et le **nom**.
- L'ancre est ce que l'on croit d'avance. En général une racine, mais pas forcément.
:::
