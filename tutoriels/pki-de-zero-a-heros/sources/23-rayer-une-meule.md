# Partie 5 : Révoquer {.part}

::: part-intro
Un certificat vit jusqu'à sa date de fin, même si la clé a été volée, même si l'employé est parti, même si on l'a signé par erreur. Dans cette partie, nous apprenons à dire « celui-là, non », et surtout à vérifier que quelqu'un nous écoute. À la fin, un portable disparaît dans un train.
:::

## Rayer une meule

Il traîne chez nous un certificat que personne n'aurait dû signer : celui de *Petit chef*, au chapitre 14. Il est parfaitement valide :

{{step:ch23-avant}}

On ne peut pas le modifier : il est signé. On ne peut pas le reprendre : il est copié on ne sait où. On ne peut que **prévenir les autres**. C'est cela, la **révocation**.

### Le trait dans le registre

{{step:ch23-revoquer}}

La commande veut le certificat, et une **raison**. Regardons le registre :

{{step:ch23-registre}}

Le `V` est devenu un `R`, suivi de deux dates : celle de la fin prévue, et celle de la révocation. La ligne ne s'efface pas. Un registre où l'on gomme n'est pas un registre.

Les raisons sont normalisées. Voici celles qui servent :

| Raison | Quand |
| --- | --- |
| `keyCompromise` | la clé est volée, ou on le soupçonne |
| `CACompromise` | la clé d'une **autorité** est volée : très mauvaise journée |
| `affiliationChanged` | la personne a changé de service ou de nom |
| `superseded` | remplacé par un autre |
| `cessationOfOperation` | le service n'existe plus |
| `privilegeWithdrawn` | on retire le droit, sans accuser la clé |

::: question
Et si je n'ai pas envie de dire pourquoi ?
:::

Vous pouvez ne rien dire. Mais `keyCompromise` change le comportement de ceux qui lisent : si la clé est volée, même ce qui a été signé *avant* devient suspect. Dites-le quand c'est le cas, et ne le dites pas pour faire l'important.

### Il ne s'est rien passé

Prévenons le monde. Ou plutôt, demandons au monde s'il est au courant :

{{step:ch23-rien}}

Deux fois `OK`. La première commande ne cherche même pas à savoir. La seconde vérifie la liste publiée… qui date d'avant.

::: warning
Voilà l'erreur la plus répandue de tout ce chapitre. `openssl ca -revoke` écrit dans **votre** registre, dans **votre** cave. Tant que vous n'avez pas publié une nouvelle CRL, vous avez révoqué pour vous-même.
:::

### Le grand ménage

Pendant que nous y sommes, réglons le sort des quatre certificats du TP. La phrase une seule fois, comme au chapitre 22 :

{{step:ch23-phrase}}

{{step:ch23-menage}}

Et le dossier disparaît, avec ses clés.

Vous remarquez que nous avons aussi révoqué `perime`, dont la date était passée depuis un mois. Ce n'est pas nécessaire : un certificat expiré est déjà refusé partout. C'est d'ailleurs ce qui empêche les listes de grandir sans fin. La norme permet de retirer un certificat de la liste une fois qu'il a expiré, à condition qu'il ait figuré sur au moins une liste publiée après sa date de fin.

### La nouvelle liste

{{step:ch23-liste}}

Prenons-la dans l'ordre :

- **le numéro** : `2`. Il monte à chaque liste, et un client sait ainsi laquelle est la plus récente ;
- **les dates** : fabriquée aujourd'hui, à remplacer dans sept jours ;
- **les révoqués** : un numéro de série, une date, une raison. Rien d'autre. Pas de nom, pas de commentaire.

::: info
Une CRL ne contient donc que des numéros. Voilà pourquoi le numéro de série doit être unique chez une même autorité, et pourquoi nous avons tenu à un registre propre dès le chapitre 14.
:::

On publie :

{{step:ch23-publier}}

### Cette fois, on nous entend

{{step:ch23-apres}}

`certificate revoked`, à la profondeur 0 : c'est le certificat lui-même.

Mais regardez la première ligne. Sans `-crl_check`, `openssl` répond toujours `OK`. **Il ne vous prévient pas qu'il n'a pas vérifié.** C'est le comportement par défaut de presque tous les logiciels, et nous allons y revenir.

### Toute la chaîne

`-crl_check` regarde le dernier maillon. `-crl_check_all` les regarde tous :

{{step:ch23-toute-la-chaine}}

Premier essai : `unable to get certificate CRL`, à la profondeur 1. Pour savoir si l'**émettrice** est révoquée, il faut la liste de celui qui l'a signée : la racine. C'est à cela que sert la petite liste vide que nous avons remontée de la cave. Avec les deux, tout va bien.

`curl` fonctionne de la même façon, avec les mêmes exigences :

{{step:ch23-curl}}

### La liste de la semaine dernière

Que se passe-t-il si l'on oublie de republier ? Attendre une semaine serait long. Fabriquons une liste qui ne vit qu'une minute, sans la publier :

{{step:ch23-courte}}

On va se servir un café. Deux minutes plus tard :

{{step:ch23-perimee}}

`CRL has expired`. Le certificat de la boutique n'a **rien**. Personne ne l'a révoqué. Il est refusé quand même, comme tous ceux de l'émettrice, parce que la liste est trop vieille pour qu'on la croie.

::: question
C'est absurde ! Pourquoi ne pas se contenter de la vieille ?
:::

Parce qu'un voleur vous la servirait. Il lui suffirait de garder une copie de la liste d'avant le vol, et de vous la présenter indéfiniment. La date de péremption limite cette attaque à la durée de vie de la liste.

De là vient tout le réglage. Une liste **courte** prévient vite, mais tombe en panne au premier incident. Une liste **longue** laisse le temps de réparer, mais laisse aussi le temps au voleur. Une pratique raisonnable : publier **chaque jour** une liste valable **sept jours**. Cela laisse six jours pour s'apercevoir que la machine ne publie plus.

### Que la machine s'en charge

Personne ne tapera une phrase secrète tous les matins à six heures. Il faut un script :

{{step:ch23-script}}

{{step:ch23-phrase-encore}}

{{step:ch23-fichier}}

{{step:ch23-cron}}

Quelques détails qui comptent :

- `set -e` : à la première erreur, on s'arrête. Plutôt garder la liste d'hier que publier un fichier vide ;
- on **vérifie** la signature de la nouvelle liste avant de la montrer, en cherchant les mots `verify OK` ;
- on écrit à côté, puis `mv` : le remplacement est instantané, personne ne télécharge une moitié de liste ;
- `logger` laisse une trace dans le journal, que quelqu'un devrait lire.

::: question
Pourquoi ce `grep` ? `openssl` ne rend-il pas un code d'erreur, comme tout le monde ?
:::

Essayons avec une autorité qui porte le même nom, mais pas la même clé :

{{step:ch23-piege}}

`verify failure`… et **code 0**, « tout va bien ». Un script qui se fierait au code de retour publierait n'importe quoi, la conscience tranquille. C'est un trait de caractère de cette commande, et j'y suis tombé moi-même : la première version de ce livre ne lisait que le code. Avant de confier une vérification à un script, faites-la **échouer** une fois, et regardez ce qu'il en fait.

::: warning
Et la phrase secrète est maintenant dans un fichier, à côté de la clé qu'elle protège. Autant accrocher la clé du coffre à la poignée. Ne nous racontons pas d'histoires : ce fichier n'arrête plus un voleur devenu `root` sur `SRV-AC`. Il protège encore les sauvegardes, à condition de ne pas les sauvegarder ensemble. C'est le prix de l'automatisme pour une autorité en ligne, et la vraie réponse est un matériel dédié (chapitre 38). La racine, elle, n'a pas ce problème : elle ne fait rien toute seule.
:::

::: summary
- Révoquer, c'est **trois** gestes : `ca -revoke`, `ca -gencrl`, **publier**. Avec le premier seulement, il ne s'est rien passé.
- La CRL contient des numéros de série, des dates et des raisons, signés par l'autorité qui a émis les certificats.
- Chaque maillon se vérifie avec la liste de **son** émetteur.
- Une CRL périmée fait refuser tout le monde. On publie bien plus souvent qu'elle ne périme.
- La plupart des logiciels ne vérifient rien si on ne le leur demande pas.
:::
