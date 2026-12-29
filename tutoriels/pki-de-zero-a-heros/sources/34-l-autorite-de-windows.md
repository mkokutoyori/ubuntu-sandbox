## L'autorité de Windows

Blanche a acheté un serveur Windows. Dans quelques mois, les postes du bureau seront rangés dans un **domaine**, et le prestataire a déjà glissé une phrase dans son devis : « installation d'une PKI Microsoft ». Il compte cocher une case, et créer une racine toute neuve.

Vous avez une racine. Une vraie, avec une cérémonie, un coffre et des témoins. Il n'en faut pas une deuxième.

Le rôle s'appelle **AD CS**, pour *Active Directory Certificate Services*. Bonne nouvelle : vous savez déjà tout ce qu'il fait. Seuls les noms changent.

| Chez nous, avec OpenSSL | Chez Microsoft |
|---|---|
| un profil dans `emettrice.cnf` | un **modèle** (*certificate template*) |
| `index.txt` | la base de l'autorité |
| `openssl req -new` | `certreq -new` |
| `openssl ca -in …` | `certreq -submit` |
| `/etc/ssl/certs` | le magasin `Cert:\LocalMachine\Root` |

### Deux caractères

Une autorité Microsoft s'installe sous l'une de ces deux formes :

- **autonome** (*standalone*) : elle n'a besoin de personne. Chaque demande attend qu'un humain l'approuve. C'est notre guichet ;
- **d'entreprise** (*enterprise*) : elle vit dans un domaine Active Directory. Elle connaît les machines et les personnes, et elle répond **toute seule**, selon les modèles.

La seconde est celle que l'on rencontre partout, parce qu'elle peut équiper mille postes sans une seule demande à la main. Il lui faut un domaine. Créons-le :

{{step:ch34-foret}}

{{step:ch34-domaine}}

Le serveur a redémarré, et il est devenu son propre serveur DNS. Du coup, il a oublié le reste de la maison : `srv-ac.combelune.example` ne lui dit plus rien. On lui indique à qui demander ce qu'il ne sait pas :

{{step:ch34-redirecteur}}

::: info
Un domaine demande bien plus que deux lignes. Le livre sur la sécurité de Windows Server lui consacre une partie entière. Ici, il ne sert que de sol à notre autorité.
:::

### Sous notre racine

{{step:ch34-role}}

La case à ne pas cocher sans réfléchir est celle du type. `EnterpriseRootCa` fabriquerait une racine de plus. Nous voulons `EnterpriseSubordinateCa`, une autorité **subordonnée** :

{{step:ch34-autorite}}

Lisez cet avertissement jusqu'au bout. L'installation est *incomplète*, et c'est normal : Windows a créé la clé, l'a gardée, et vous tend une demande.

{{step:ch34-demande}}

La suite, vous l'avez déjà faite trois fois. Clé USB, chalet, phrase de passe, profil d'une émettrice :

{{step:ch34-signer}}

{{step:ch34-rapporter}}

Retour sur le serveur Windows :

{{step:ch34-installer}}

::: question
Refusé ? Nous venons pourtant de le signer !
:::

Et par qui ? Par la racine R2, que ce serveur n'a jamais vue. Il fait son métier : il remonte la chaîne, et tombe sur une inconnue. On lui apporte l'ancre d'abord, copiée depuis `SRV-AC` :

{{step:ch34-racine}}

{{step:ch34-ancre}}

::: remember
Une autorité d'entreprise Microsoft n'a pas à être une racine. Placée sous la vôtre, elle hérite de la confiance déjà installée, et vous pourrez la révoquer.
:::

### Demander un certificat

{{step:ch34-modeles}}

Chaque nom de la liste est un modèle. `WebServer` convient pour un serveur. La demande se prépare dans un petit fichier de politique, l'équivalent de notre fichier `.cnf` :

{{step:ch34-politique}}

`2.5.29.17` est le numéro officiel du SAN : Windows préfère ici le numéro au nom. Notez aussi `Exportable = FALSE` : nous y revenons dans une minute.

{{step:ch34-soumettre}}

Aucun guichet, aucune question. La commande `-submit` a répondu dans la seconde, et `-accept` a réuni le certificat et sa clé dans le magasin :

{{step:ch34-magasin}}

::: info
Sur une autorité **autonome**, `-submit` aurait répondu `Certificate request is pending: Taken Under Submission (0)`. L'administrateur l'aurait approuvée avec `certutil -resubmit 1`, et vous l'auriez retirée avec `certreq -retrieve 1`.
:::

Et la clé ? Le Faussaire, s'il ouvre une session sur ce serveur, essaiera ceci :

{{step:ch34-voler}}

::: warning
C'est une serrure, pas un coffre. Un administrateur de la machine muni d'un outil adapté sait contourner ce drapeau, car la clé est tout de même sur le disque. Pour une clé qui ne peut **vraiment** pas sortir, il faut du matériel : c'est le sujet du chapitre 38.
:::

### Tout le monde se comprend

Dernière vérification, sur le serveur Linux, avec les outils du début du livre :

{{step:ch34-montrer}}

{{step:ch34-verifier}}

Une demande préparée par Windows, signée par Windows, sous une racine OpenSSL, vérifiée par Linux. Les normes servent à cela.

### Le modèle dangereux

Une autorité qui répond toute seule fait gagner un temps fou. À vous, et au Faussaire.

Imaginez un modèle qui réunit quatre réglages :

1. n'importe quel employé du domaine a le droit de le demander ;
2. aucune approbation n'est exigée ;
3. le certificat sert à **ouvrir une session** (`clientAuth`) ;
4. le demandeur **écrit lui-même le nom** dans sa demande.

Chacun, pris seul, a une bonne raison d'exister. Ensemble, ils permettent à un stagiaire de demander un certificat au nom de l'administrateur du domaine, et de l'obtenir. Aucun mot de passe volé, aucun virus. Les spécialistes ont baptisé ce cas **ESC1**, le premier d'une longue liste publiée en 2021 par des chercheurs de SpecterOps.

::: remember
La question à poser devant chaque modèle : **qui choisit le nom écrit dans le certificat ?** Si c'est le demandeur, quelqu'un doit relire.
:::

Souvenez-vous du petit chef, au chapitre 14 : il demandait une couronne, et notre profil lui a rendu un badge. Un modèle est un guichet sans guichetier.

::: audit
- Quelle est la liste des modèles **publiés**, et à quoi sert chacun ? On retire ceux dont personne ne se souvient.
- Pour chacun : qui peut le demander, qui choisit le nom, qui approuve ?
- Le serveur AD CS est-il protégé comme un contrôleur de domaine ? Qui le tient peut devenir n'importe qui.
- La liste de révocation est-elle publiée à une adresse que les machines **hors du domaine** savent lire ? Par défaut, une partie des adresses est en LDAP.
:::

::: question
À vous de jouer. Le prestataire insiste : « Une racine Microsoft, c'est plus simple, tout le domaine lui fait confiance automatiquement. » Que répondez-vous ?
:::

Que notre racine peut l'être aussi : un administrateur la publie une fois dans le domaine, et chaque poste la reçoit. Et que le jour où le serveur Windows sera compromis, nous révoquerons une émettrice, au lieu de changer toutes les ancres de la maison.

::: summary
- **AD CS** est la PKI de Microsoft. Un **modèle** y joue le rôle d'un profil.
- Installez-la **sous** votre racine hors ligne : type `EnterpriseSubordinateCa`, demande signée, puis `certutil -installcert`.
- `certreq -new`, `-submit`, `-accept` : préparer, soumettre, ranger.
- Une clé non exportable gêne le voleur, sans l'arrêter.
- Un modèle ouvert à tous, sans relecture, où l'on choisit son nom et qui ouvre une session, livre le domaine entier.
:::
