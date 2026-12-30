## La cérémonie des clés

Mardi, huit heures, dans la cave. Il y fait onze degrés. Sur une table en bois, entre deux rangées de meules, un ordinateur portable sans carte réseau active. Autour : Blanche, Anselme, vous, et Inès qui tient le procès-verbal.

Ce qui va se passer s'appelle une **cérémonie des clés**. Le mot fait sourire. Il est exact : on fabrique devant témoins, en suivant un script écrit à l'avance, un objet unique que l'on ne refera pas avant quinze ans. Si quelqu'un demande un jour « qui me dit que vous n'avez pas gardé une copie de la clé ? », la réponse sera le procès-verbal, avec quatre signatures.

### Vérifier la pièce

Première ligne du script : l'heure, et l'absence de réseau. Sur `AC-RACINE` :

{{step:ch12-horloge}}

L'heure compte. Une machine éteinte pendant des mois dérive, et la date sera gravée dans le certificat. Une racine datée de demain serait refusée partout aujourd'hui.

### Le bureau de l'autorité

{{step:ch12-dossiers}}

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

{{step:ch12-reglement}}

Quarante et une lignes, et pas une de trop. Lisons-les comme un notaire.

`[ racine ]` dit où sont les choses, avec quelle fonction de hachage on signe (`sha384`, assortie à P-384), et que la liste de révocation de la racine vaut **180 jours**. Il faudra donc rouvrir ce coffre tous les cinq mois environ, pour publier une liste neuve avant la fin de l'ancienne. Inscrivez-le dans l'agenda de quelqu'un, tout de suite.

`[ politique ]` dit ce que l'on exige du **nom** des demandeurs. `match` : même pays, même organisation que nous. `supplied` : un `CN`, peu importe lequel, mais il en faut un.

`[ v3_racine ]` est le profil de la racine elle-même : autorité, qui signe des certificats et des listes. Rien d'autre.

`[ v3_emettrice ]` est le profil que la racine **donnera** à l'émettrice. Deux lignes à repérer :

- `pathlen:0` : tu es une autorité, mais tu ne peux pas en créer d'autres. L'émettrice signera des serveurs et des gens, jamais une sous-émettrice ;
- les deux adresses en `pki.combelune.example`, où l'on trouvera le certificat de la racine et sa liste de révocation. Cette adresse n'existe pas encore. Elle existera au chapitre 15.

### La clé

Le moment solennel. Blanche tape la première moitié de la phrase, `Les sonnailles de juin`, Anselme tape une espace et la seconde, `montent a la combe`. Chacun détourne les yeux pendant le tour de l'autre. Puis ils recommencent, pour confirmer.

{{step:ch12-cle}}

`-aes-256-cbc` chiffre la clé privée avec la phrase. La première ligne du fichier le confirme : `ENCRYPTED PRIVATE KEY`. Celui qui volerait l'ordinateur aurait encore une phrase de quarante et un caractères à deviner.

::: warning
Rien ne s'affiche pendant que l'on tape une phrase secrète, pas même des étoiles. C'est normal. Dans le laboratoire, la phrase complète est :
`Les sonnailles de juin montent a la combe`
Pas d'accent : le jour où il faudra la taper sur un clavier inconnu, vous me remercierez.
:::

### Le certificat racine

{{step:ch12-racine}}

`-x509` : auto-signé. `-extensions v3_racine` : avec le bon profil. `-days 7300` : vingt ans. La racine se signe elle-même, parce qu'il n'y a personne au-dessus.

{{step:ch12-lire}}

Titulaire et émetteur identiques, `CA:TRUE`, `Certificate Sign, CRL Sign`. Et une date de fin en décembre 2046. Le stagiaire qui la renouvellera va encore à l'école maternelle.

### L'empreinte, la seule chose qui sort de la cave

{{step:ch12-empreinte}}

Inès **recopie cette ligne à la main** dans le procès-verbal. Blanche la relit à voix haute, Anselme suit du doigt. Tout le monde signe.

::: question
Pourquoi à la main, à l'heure du presse-papiers ?
:::

Souvenez-vous du chapitre 6. Le certificat racine va voyager par le réseau, par des chemins où un faussaire peut le remplacer. L'empreinte écrite sur du papier est l'**autre chemin**. Quand quelqu'un installera la racine, il comparera avec le papier. Le Faussaire peut fabriquer un certificat au même nom ; il ne peut pas lui donner la même empreinte.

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
