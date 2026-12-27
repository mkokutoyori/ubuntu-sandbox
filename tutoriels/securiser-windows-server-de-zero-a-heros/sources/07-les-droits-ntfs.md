## Les droits NTFS

Reprenons notre immeuble de bureaux. Le badge (le compte) vous fait entrer dans le bâtiment. Mais à l'intérieur, chaque porte a sa propre serrure, et sur chaque porte est affichée une petite liste : « la direction peut entrer, la comptabilité peut entrer, les autres non ». Cette liste, sur un serveur Windows, s'appelle une **ACL**, et chaque dossier, chaque fichier en possède une. C'est **NTFS**, le système de fichiers de Windows, c'est-à-dire sa façon de ranger les données sur le disque, qui la conserve et la fait respecter.

Dans ce chapitre, nous allons apprendre à lire ces listes, comprendre comment elles se transmettent d'un dossier à ce qu'il contient, et surtout fermer le dossier `C:\Compta` à tous ceux qui n'ont rien à y faire.

### Un nouveau collègue

Le cabinet vient d'embaucher Julien, un commercial. Il n'a rien à faire dans la comptabilité. Créons-lui un compte, avec ce que nous avons appris aux deux chapitres précédents (un mot de passe long, qui ne contient pas son nom). `New-LocalUser` crée le compte et s'arrête là : le nouveau venu n'appartient à **aucun** groupe. C'est à nous de le ranger dans `Users` :

{{step:ch07-julien}}

Julien est un utilisateur ordinaire : membre de `Users`, et de rien d'autre. Voyons maintenant ce qu'il peut faire.

### Lire une ACL

L'outil historique pour lire les droits d'un dossier s'appelle `icacls`. Commençons par la racine du disque, `C:\` :

{{step:ch07-racine}}

Chaque ligne est une **ACE** (*Access Control Entry*), une entrée de la liste. Elle se lit ainsi : **qui**, deux-points, puis des **drapeaux** entre parenthèses, et pour finir les **droits** accordés. La première ligne dit donc : « le groupe `Administrators` a le contrôle total, `F` ».

Les droits de base tiennent en quelques lettres :

| Lettre | Droit | Ce qu'il permet |
|--------|-------|-----------------|
| `F` | *Full control* | tout, y compris changer les droits |
| `M` | *Modify* | lire, écrire, créer, **supprimer** |
| `RX` | *Read & execute* | lire les fichiers et lancer les programmes |
| `R` | *Read* | lire seulement |
| `W` | *Write* | écrire seulement |
| `D` | *Delete* | supprimer |
| `N` | *No access* | aucun accès |

Les drapeaux, eux, disent **à qui l'entrée se transmet** :

| Drapeau | Signification |
|---------|---------------|
| `(OI)` | *Object inherit* : les **fichiers** du dossier reçoivent cette entrée |
| `(CI)` | *Container inherit* : les **sous-dossiers** la reçoivent |
| `(IO)` | *Inherit only* : l'entrée ne s'applique **pas** au dossier lui-même, seulement à son contenu |
| `(NP)` | *No propagate* : la transmission s'arrête aux enfants directs |
| `(I)` | *Inherited* : cette entrée n'a pas été posée ici, elle a été **héritée** du dossier parent |

Relisez maintenant la racine. Les administrateurs et `SYSTEM`, le compte sous lequel tourne Windows lui-même, ont le contrôle total, partout (`(OI)(CI)`). Les membres de `Users` peuvent lire partout. Et le groupe spécial `Authenticated Users`, « toute personne qui a ouvert une session », peut **créer des dossiers** à la racine (`AD`, *append data*), et **modifier** tout ce qui se trouve dessous (`(OI)(CI)(IO)(M)`).

### L'héritage

Regardons le dossier de la compta :

{{step:ch07-compta}}

Toutes les lignes portent le drapeau `(I)` : personne n'a jamais réglé les droits de ce dossier, il a simplement **hérité** de ceux de `C:\`. C'est le comportement normal de Windows : un dossier que l'on crée reçoit les droits de son parent, et les transmet à son tour à ce qu'il contient. Le fichier `clients.csv` ne fait pas exception :

{{step:ch07-fichier}}

::: question
Pourquoi `Authenticated Users` apparaît-il deux fois sur `C:\Compta` ?
:::

Parce que l'entrée de la racine était « héritable seulement » (`IO`). En la recevant, Windows la coupe en deux : une entrée `(I)(M)` qui s'applique au dossier lui-même, et une copie `(I)(OI)(CI)(IO)(M)` qui continuera de se transmettre à ce que le dossier contient. Le résultat est le même que s'il n'y avait qu'une ligne : tout utilisateur connecté peut **modifier** le dossier et tous ses fichiers.

Et c'est là qu'est le problème. Julien n'est pas comptable, mais il est authentifié : il a donc le droit de modifier les comptes des clients. Vérifions-le depuis `SRV-SAUVEGARDE`, une machine du réseau des serveurs, en nous connectant au partage avec le compte de Julien. L'outil est `smbclient`, celui qu'employait le pirate au chapitre 1. Il se lit de gauche à droite : le serveur et le partage, `-U` suivi du compte et du mot de passe séparés par un `%`, puis `-c` et l'ordre à exécuter une fois entré. Ici `get`, qui rapporte un fichier :

{{step:ch07-julien-lit}}

Julien a récupéré le fichier sans la moindre difficulté.

### Le même tableau, version PowerShell

`icacls` est pratique pour un coup d'œil, mais PowerShell offre la même information sous forme d'objets, avec `Get-Acl`. Sa propriété `Access` contient une règle par ACE :

{{step:ch07-get-acl}}

On retrouve nos cinq lignes, avec une colonne `IsInherited` qui joue le rôle du `(I)` d'`icacls`.

::: info
Et ce `-536805376` à la place d'un droit ? C'est la deuxième entrée d'`Authenticated Users`, celle qui ne fait que se transmettre. Elle est enregistrée sous une forme « générique », que PowerShell ne sait pas traduire en mots ; il affiche donc le nombre brut. Ce n'est pas une erreur, et vous le verrez sur tous les serveurs Windows du monde.
:::

### Fermer le dossier de la compta

Le plan est simple : couper l'héritage de `C:\Compta`, et y poser **trois** entrées seulement :

- `Administrators` et `SYSTEM` en contrôle total, pour que le serveur et ses administrateurs puissent toujours y travailler (sauvegardes, antivirus, dépannage) ;
- le groupe `Comptables`, créé au chapitre 5, en modification.

`icacls` fait tout cela en une seule commande. L'option `/inheritance:r` supprime l'héritage (*remove*), puis `/grant` accorde les droits listés :

{{step:ch07-proteger}}

::: warning
Dans PowerShell, **mettez toujours les droits entre guillemets** : `"Comptables:(OI)(CI)M"`. Sans guillemets, PowerShell prend `(OI)` pour une expression à calculer, et `icacls` reçoit n'importe quoi. Dans l'invite de commandes classique (`cmd.exe`), les guillemets sont inutiles, mais ils ne gênent pas.
:::

Relisons le résultat, sur le dossier et sur le fichier :

{{step:ch07-verifier}}

Les entrées du dossier n'ont plus le drapeau `(I)` : elles sont posées **ici**, explicitement. Et le fichier, lui, a hérité de la nouvelle liste, et de rien d'autre : `Users` et `Authenticated Users` ont disparu.

::: question
Quelle différence entre `/inheritance:r` et `/inheritance:d` ?
:::

Les deux coupent l'héritage. `/inheritance:d` (*disable*) **recopie** d'abord les entrées héritées en entrées explicites : rien ne change, sauf que le dossier ne suit plus son parent. `/inheritance:r` (*remove*) les **supprime** : il ne reste que ce que vous ajoutez vous-même. Pour un dossier sensible, `r` est plus sûr, puisqu'on repart d'une liste propre.

### Vérifions

Julien retente sa chance :

{{step:ch07-julien-refuse}}

`NT_STATUS_ACCESS_DENIED` : le partage le laisse entrer (nous le réglerons au chapitre suivant), mais NTFS lui ferme la porte du fichier. Marie, en revanche, membre de `Comptables`, travaille comme avant :

{{step:ch07-marie-lit}}

Enfin, un fichier créé plus tard dans le dossier reçoit automatiquement les bons droits, sans que personne ait à y penser. C'est tout l'intérêt de l'héritage :

{{step:ch07-nouveau-fichier}}

### Refuser plutôt qu'accorder ?

`icacls` accepte aussi, à la place de `/grant`, une option `/deny`. Une entrée de **refus** l'emporte toujours sur une entrée d'autorisation : si Julien était membre de `Comptables` mais visé par un refus, il serait refusé.

C'est tentant, mais c'est presque toujours une mauvaise idée. Les refus rendent les droits difficiles à lire (« pourquoi Paul n'a-t-il pas accès alors qu'il est dans le bon groupe ? »), et ils piègent souvent ceux qui ne s'y attendaient pas, des administrateurs compris. La bonne méthode est celle que nous venons d'appliquer : **ne rien accorder d'autre que le nécessaire**. Ce qui n'est pas accordé est refusé.

### À vous de jouer

**1. Les modèles de lettres.** Le patron veut un dossier `C:\Modeles` où tout le personnel vient **lire** les modèles de lettres. Seuls les administrateurs doivent pouvoir les modifier. Votre collègue crée le dossier et vous dit : « C'est bon, par défaut `Users` ne peut que lire. » Créez le dossier (`New-Item -ItemType Directory -Path C:\Modeles`), lisez son ACL, et dites-lui ce qu'il a oublié. Puis réglez le problème en une seule commande.

**2. Le droit qui colle.** Le même collègue veut ajouter les `Comptables`. Il leur donne `M`, se ravise, et retape la commande avec `RX`, sûr de les avoir ramenés à la lecture seule. Refaites ses deux commandes. Que peuvent vraiment faire les comptables ? Trouvez ce qu'il fallait ajouter à la seconde. Supprimez enfin le dossier, il n'a servi qu'à cela.

### Correction

**1. Les modèles de lettres.** Regardons ce que le dossier a reçu à sa naissance :

{{step:ch07-exo-modeles}}

Votre collègue a lu la ligne `Users` et s'est arrêté là. Or une personne reçoit **tout** ce que ses groupes lui donnent. Marie est dans `Users`, qui lit ; elle est aussi dans `Authenticated Users`, qui **modifie**. La somme des deux, c'est la modification.

La solution est celle de `C:\Compta` : on coupe l'héritage et on pose sa propre liste.

{{step:ch07-exo-lecture}}

L'oubli fréquent, ici, ce sont les lignes `Administrators` et `SYSTEM`. Avec `/inheritance:r`, ce que vous n'écrivez pas n'existe plus. Un dossier que l'administrateur lui-même ne peut plus corriger, c'est une façon originale de commencer la semaine.

**2. Le droit qui colle.** Les deux commandes de votre collègue se terminent sans la moindre plainte :

{{step:ch07-exo-collegue}}

Et pourtant les comptables ont toujours `(M)`. `/grant` veut dire « **ajoute** ce droit ». Ajouter la lecture à quelqu'un qui peut déjà modifier ne lui enlève rien. Pour **remplacer** ses droits, on écrit `/grant:r`, avec le `r` de *replace* :

{{step:ch07-exo-remplacer}}

Cette fois, `(RX)`. La leçon dépasse `icacls` : « la commande a réussi » ne veut pas dire « le résultat est celui que je voulais ». Après chaque changement de droits, on relit la liste.

::: summary
- Chaque fichier et chaque dossier porte une **ACL**, une liste d'**ACE** : qui, quels drapeaux d'héritage, quels droits.
- `icacls <chemin>` affiche l'ACL ; `(Get-Acl <chemin>).Access` en donne la version objet.
- Les droits de base : `F` (contrôle total), `M` (modification), `RX` (lecture et exécution), `R`, `W`, `D`, `N`.
- `(OI)` et `(CI)` transmettent une entrée aux fichiers et aux sous-dossiers, `(IO)` ne l'applique qu'au contenu, `(I)` signale une entrée **héritée**.
- Par défaut, tout dossier hérite de `C:\`, où `Users` peut **lire** et `Authenticated Users` **modifier** : un dossier sensible doit être fermé explicitement.
- `icacls <dossier> /inheritance:r /grant "Groupe:(OI)(CI)M"` coupe l'héritage et pose une liste propre ; dans PowerShell, les droits se mettent **entre guillemets**.
- On accorde des droits à des **groupes**, et l'on évite les refus (`/deny`) : ce qui n'est pas accordé est refusé.
:::
