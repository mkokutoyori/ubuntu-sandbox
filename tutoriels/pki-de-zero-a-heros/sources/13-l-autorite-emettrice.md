## L'autorité émettrice

La racine est née. Elle n'a qu'une chose à faire avant de retourner dormir : autoriser l'émettrice.

Et voici un moment important, parce que vous le vivrez ensuite des centaines de fois. L'émettrice ne va **pas** recevoir une clé. Elle va fabriquer la sienne, chez elle, et demander que l'on signe la partie publique. Cette demande porte un nom : une **CSR**, *Certificate Signing Request*.

<figure><img src="figures/demande.svg" alt="Le demandeur fabrique sa paire, garde la privée, envoie une demande signée ; l'autorité contrôle et renvoie un certificat"/><figcaption>La clé privée ne voyage jamais. Ce qui voyage, c'est une demande, puis un certificat.</figcaption></figure>

### La demande

Sur `SRV-AC` :

{{step:ch13-demande}}

On fabrique la clé et la demande d'un seul geste. La phrase secrète de l'émettrice est `Un sel gris pour chaque meule du lundi`. Elle est différente de celle de la racine, évidemment, et ce sont ceux qui travaillent au guichet qui la connaissent.

{{step:ch13-porter}}

La demande contient un nom, une clé publique, et une **signature faite avec la clé privée** correspondante. Cette signature ne prouve pas qui l'on est. Elle prouve que l'on possède bien la clé privée : on ne peut pas demander un certificat pour la clé publique du voisin.

### La clé USB descend à la cave

Copiez tout, de `-----BEGIN` à `-----END`, lignes comprises, et collez-le sur `AC-RACINE` :

{{step:ch13-recevoir}}

`self-signature verify OK` : la demande est arrivée intacte, et le demandeur possède la clé. Le titulaire est le bon. La clé fait 384 bits, comme convenu.

::: warning
**On lit toujours une demande avant de la signer.** Le logiciel vérifie la forme, pas l'intention. C'est votre signature qui part, pas la sienne.
:::

### La racine signe

{{step:ch13-signer}}

Arrêtons-nous sur la commande, elle est au cœur du métier :

- `openssl ca` se comporte en **autorité** : elle suit le règlement, tient le registre, archive une copie ;
- `-extensions v3_emettrice` : c'est la racine qui choisit les droits, pas le demandeur ;
- `-days 1825` : cinq ans ;
- `-notext` : ne pas ajouter la traduction en clair dans le fichier.

Elle montre ce qu'elle va signer, et demande deux fois. `y`, une première fois : je signe. `y`, une seconde : j'inscris au registre.

::: info
Vous croiserez souvent `openssl x509 -req` pour signer une demande. C'est plus court, mais cette commande ne tient **aucun registre** : elle signe et elle oublie. Impossible ensuite de révoquer proprement, puisque l'on ne sait plus ce que l'on a signé. Pour une vraie autorité, c'est `openssl ca`.
:::

Regardons le registre :

{{step:ch13-registre}}

Une ligne par certificat, avec des champs séparés par des tabulations : `V` pour *valide*, la date de fin au format année-mois-jour-heure, un champ vide (la date de révocation, si elle existait), le numéro de série, et le nom. Voilà le cahier d'affinage de la racine.

### Remonter à la surface

{{step:ch13-rapporter}}

Deux certificats à remonter : celui de l'émettrice, et celui de la racine. Sur `SRV-AC` :

{{step:ch13-coller}}

Et la dernière commande n'est pas là pour faire joli : comparez l'empreinte avec celle du **procès-verbal**. Elles sont égales, la racine est arrivée entière.

{{step:ch13-verifier}}

`emettrice.crt: OK`. L'émettrice a un certificat signé par la racine, elle est autorité, et `pathlen:0` l'empêche d'en nommer d'autres. La troisième commande colle les deux certificats dans `chaine.pem`, qui resservira.

Sur `AC-RACINE`, il ne reste qu'à éteindre, ranger la machine dans le coffre, et remonter boire quelque chose de chaud. (Dans le laboratoire, laissez-la allumée : nous aurons encore besoin d'elle dans deux chapitres.)

### La même chose, sans le presse-papiers ?

::: question
Tout de même, ne serait-ce pas plus simple de fabriquer la clé de l'émettrice sur la racine, et d'emporter les deux fichiers ?
:::

Plus simple, oui. Et la clé privée de l'émettrice aurait alors existé à deux endroits, plus une clé USB dans une poche. Le principe de la demande est celui-ci : **une clé privée naît là où elle servira, et n'en bouge pas**. Il y a une exception, le certificat d'une personne livré dans un `.p12`, et ce sera l'occasion de prendre des précautions.

::: summary
- Une **CSR** contient un nom, une clé publique, et une preuve que l'on possède la clé privée.
- La clé privée ne voyage pas. La demande fait l'aller, le certificat fait le retour.
- L'autorité **lit** la demande, puis choisit elle-même les droits avec `-extensions`.
- `openssl ca` tient un registre (`index.txt`), `openssl x509 -req` non.
- `pathlen:0` : une émettrice qui ne peut pas créer d'autres autorités.
:::
