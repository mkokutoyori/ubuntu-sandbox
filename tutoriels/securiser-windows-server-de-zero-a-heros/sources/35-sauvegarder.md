# Partie 9 : Le jour où tout brûle {.part}

::: part-intro
Les défauts du premier état des lieux corrigés, un domaine en ordre, des journaux lus chaque matin. Reste une question que le patron n'a jamais posée, parce qu'il croit connaître la réponse : « Et si on perdait tout ? » Cette partie y répond en trois temps. On fabrique une copie, on prouve qu'elle sert à quelque chose, puis on la joue pour de vrai, un matin où plus un fichier ne s'ouvre. 

Laboratoire de départ : le vôtre, dans l’état où la partie précédente l’a laissé, ou `labs/34-fin-de-la-partie-8.json`.
:::

## Sauvegarder

Dans le placard, à côté de `SRV-ARPEGE`, il y a une machine que nous croisons depuis le premier jour sans jamais lui avoir demandé son métier : `SRV-SAUVEGARDE`. Son nom promet beaucoup. Nous y avons rangé des journaux. Des sauvegardes, il n'y en a aucune.

::: question
Le cabinet a une machine qui s'appelle « sauvegarde ». Que manque-t-il pour avoir une sauvegarde ?
:::

Une copie, d'abord. Puis une copie *récente*. Puis une copie que l'incendie, le voleur ou le pirate n'atteint pas en même temps que l'original. Ce chapitre s'occupe des trois.

### Qu'est-ce qui nous manquerait ?

On ne sauvegarde pas « le serveur ». On sauvegarde ce qu'on ne saurait pas refabriquer. Faisons le tour :

{{step:ch35-inventaire}}

- `C:\Compta` : le travail de Marie et de Sophie. Personne ne peut le réinventer. C'est la première urgence ;
- `C:\Administration` : nos scripts et nos états de référence. Des heures de travail, et la mémoire de ce livre ;
- les comptes, les droits, les services, le registre : ce que Windows appelle l'**état du système** (*system state*). On pourrait tout refaire à la main. En une semaine, en oubliant la moitié.

Windows lui-même, en revanche, se réinstalle. L'économiser rend la copie plus petite, donc plus rapide, donc plus fréquente.

Deux questions à poser au patron, dans ses mots à lui :

1. « Combien de travail acceptez-vous de refaire ? » Une journée. C'est l'âge maximal de la dernière copie, le **RPO** des documents techniques.
2. « Combien de temps le cabinet peut-il attendre ? » Une demi-journée. C'est la durée maximale de la remise en route, le **RTO**.

Ces deux chiffres décident de tout le reste. Une copie par nuit suffit ; et nous mesurerons la remise en route au chapitre suivant.

### L'outil de la maison

Windows Server a son propre outil de sauvegarde. Il n'est pas installé :

{{step:ch35-absent}}

Comme toute fonctionnalité, il s'ajoute :

{{step:ch35-installer}}

`No backup was found` : la phrase la plus honnête que ce serveur nous ait dite.

L'outil s'appelle `wbadmin`. Il existe aussi en version fenêtres (*Sauvegarde Windows Server*, dans les outils d'administration), qui fait la même chose avec plus de clics.

### La première copie

{{step:ch35-premiere}}

Lisons la commande :

- `-backupTarget:D:` : la destination, le second disque ;
- `-include:` : les dossiers à prendre, séparés par une virgule. Les guillemets sont pour PowerShell, qui sinon couperait à la virgule ;
- `-systemState` : l'état du système en plus ;
- `-quiet` : ne pas demander confirmation.

::: info
Une ligne mérite qu'on s'y arrête : « *Creating a shadow copy of the volumes* ». Pendant la copie, Sophie continue de taper. Si l'outil lisait les fichiers un par un, il attraperait une moitié d'avant et une moitié d'après. Windows fige donc une **photo** du disque et copie la photo. Nous nous servirons directement de ces photos au chapitre suivant.
:::

Que possède-t-on maintenant ?

{{step:ch35-versions}}

Trois lignes à savoir lire. `Version identifier` est le nom de cette copie : il faudra le donner pour restaurer. `Can recover` dit ce qu'elle contient. `Backup target` dit où elle est.

{{step:ch35-disque}}

Un dossier par machine, un dossier par date, et dedans un disque virtuel (`.vhdx`). Tout tient dans `D:\WindowsImageBackup`.

### Trois, deux, un

::: question
La copie est sur `D:`. À quels accidents survit-elle ?
:::

| Accident | La copie sur `D:` |
|:---|:---|
| Marie efface un fichier | sauvée |
| Le disque `C:` meurt | sauvée |
| Le serveur brûle, ou on le vole | perdue avec lui |
| Un pirate administrateur efface tout | perdue avec le reste |

`D:` est dans la même boîte que `C:`. C'est une photocopie rangée dans le même tiroir que l'original.

La règle du métier tient en trois chiffres, **3-2-1** :

- **3** exemplaires des données (l'original et deux copies) ;
- **2** supports différents ;
- **1** exemplaire ailleurs, hors de portée.

Nous avons l'original et une copie. Il manque la troisième, et c'est la plus importante.

### Pousser ou tirer

L'idée naturelle : `SRV-ARPEGE` envoie sa copie à `SRV-SAUVEGARDE`. `wbadmin` sait le faire (`-backupTarget:\\machine\partage`). Réfléchissez deux secondes à ce que cela suppose : pour écrire là-bas, `SRV-ARPEGE` doit posséder un droit d'écriture là-bas. Le jour où un pirate est administrateur de `SRV-ARPEGE`, il hérite de ce droit. Il efface la copie d'abord, le reste ensuite. C'est exactement ce que font les rançongiciels, et ils le font en premier.

Alors inversons. Le serveur ne pousse rien : c'est le coffre qui **vient chercher**. `SRV-SAUVEGARDE` a le droit de lire chez `SRV-ARPEGE` ; `SRV-ARPEGE` n'a aucun droit chez `SRV-SAUVEGARDE`.

Il faut donc un compte pour le visiteur, qui lit et ne fait que lire. Le mot de passe se tape sans s'afficher (`Une-copie-loin-du-feu-3` dans ce laboratoire) :

{{step:ch35-compte}}

Tout ce que nous avons appris est dans ces quatre commandes : un compte par usage (chapitre 5), des droits NTFS au plus juste (chapitre 7), un partage caché, nominatif et chiffré (chapitre 8).

::: warning
Une sauvegarde contient **tout** : la comptabilité, mais aussi les comptes de l'état du système. Qui lit la copie lit le serveur. Elle mérite autant de protection que l'original, et `Everyone` n'a rien à y faire.
:::

### La porte rouverte dans notre dos

::: question
Nous venons de créer un partage. Le chapitre 16 nous avait prévenus de quelque chose. De quoi ?
:::

Interrogeons notre gardien, le script de contrôle :

{{step:ch35-porte}}

Un service de plus, `wbengine` : c'est le moteur de sauvegarde, nous l'avons installé, il est chez lui. Et une volée de règles `FPS-` que personne n'a demandées. En créant le partage, Windows a **rouvert le partage de fichiers à la terre entière**, pour rendre service. Notre règle étroite, `Arpege-SMB`, autorise déjà le coffre ; celles-là n'ont rien à faire ici.

On les referme toutes d'un coup, en comparant avec la liste de référence, puis on inscrit le nouveau service dans l'inventaire :

{{step:ch35-refermer}}

Plus aucun écart. Sans ce contrôle, nous aurions protégé les données d'une main et ouvert la maison de l'autre. C'est à cela qu'il sert, et c'est rarement un pirate qu'il attrape : c'est nous.

### Le coffre vient chercher

Sur `SRV-SAUVEGARDE`. D'abord un dossier que seul `root` peut ouvrir, et le mot de passe dans un fichier que seul `root` peut lire. Le mettre dans la ligne de commande serait le montrer à tous ceux qui regardent la liste des programmes :

{{step:ch35-coffre}}

Puis le script :

{{step:ch35-tirer}}

`recurse` descend dans les dossiers, `prompt` coupe les questions, `mget *` prend tout. Chaque passage a son dossier, nommé par la date. À la fin, deux gestes : une **empreinte** de chaque fichier, puis `chmod -R a-w` pour qu'une maladresse ne modifie plus rien.

L'empreinte sert à cela :

{{step:ch35-empreinte}}

`OK` partout : ce qui est dans le coffre est, au bit près, ce qui a été reçu. Dans six mois, la même commande dira si un disque fatigué a grignoté la copie.

### Prouver que c'est hors de portée

Une affirmation de sécurité se teste. Le visiteur peut-il écrire chez nous ? Peut-il lire autre chose que les copies ?

{{step:ch35-lecture-seule}}

Deux refus. Et dans l'autre sens, que peut faire un administrateur de `SRV-ARPEGE` contre le coffre ?

{{step:ch35-hors-de-portee}}

Aucun partage, aucun montage. Il reste SSH, et `SRV-ARPEGE` n'en a ni la clé ni le mot de passe.

::: info
Dans une plus grande maison, on irait plus loin : une copie sur un support débranché, rangé hors des murs, ou un stockage « immuable » qui refuse l'effacement pendant un nombre de jours fixé. Pour le cabinet, le patron emportera un disque externe chez lui à chaque fin de semaine. Le même script, un autre dossier.
:::

### Toutes les nuits, sans y penser

Une sauvegarde qui dépend de la mémoire de quelqu'un s'arrête à la première semaine de vacances. Côté Windows, une tâche à une heure du matin :

{{step:ch35-tache}}

Côté coffre, le passage à trois heures et demie, quand la première est finie depuis longtemps :

{{step:ch35-cron}}

Laissons passer une nuit, puis vérifions les deux :

{{step:ch35-lendemain}}

{{step:ch35-deux-copies}}

Deux versions sur `D:`, deux dossiers dans le coffre. Personne n'a rien tapé.

::: question
Et si, une nuit, la copie échoue ?
:::

C'est la panne la plus fréquente, et la plus sournoise : elle ne fait aucun bruit. On la découvre le jour où l'on a besoin de la copie. Ajoutez donc `Get-Content C:\Administration\sauvegarde.txt` à votre lecture du matin, juste après le contrôle du chapitre 21. Dix secondes.

Il nous reste à commettre l'erreur de tout le monde : croire que nous avons terminé.

### À vous de jouer

**Un octet de trop.** Un disque vieillit, un bit se retourne, et personne ne s'en rend compte. Imitons-le, mais **sur une copie de la copie**, dans `/tmp` :

{{step:ch35-exo-abimer}}

Un seul caractère a été ajouté, à un seul fichier. Rien n'a changé à l'œil nu. Comment le découvrir, et combien de fichiers seront signalés ? Une fois la réponse trouvée, jetez cette copie abîmée.

### Correction

**Un octet de trop.** C'est le travail des empreintes :

{{step:ch35-exo-controler}}

**Un** fichier en `FAILED`, tous les autres en `OK`. Une empreinte ne dit pas combien a changé, ni où : un octet ou la moitié du fichier, le résultat est le même, « ce n'est plus lui ». Et le code de retour vaut 1 au lieu de 0 : un script peut donc s'en apercevoir, même la nuit.

Si vous aviez comparé les **tailles**, vous auriez gagné cette fois-ci, à un octet près. Mais un bit retourné ne change pas la taille. Et si vous aviez recalculé `empreintes.txt` pour que « tout redevienne vert »… vous auriez réussi à certifier un fichier abîmé.

Voilà pourquoi une copie ne se croit pas sur parole. Celle du coffre, à laquelle nous n'avons pas touché, a gardé ses empreintes et ses droits en lecture seule.

::: summary
- On sauvegarde ce qu'on ne sait pas refabriquer : les données, nos scripts, l'**état du système**.
- **RPO** : combien de travail on accepte de perdre. **RTO** : combien de temps on accepte d'attendre.
- `wbadmin start backup` fabrique la copie, `wbadmin get versions` la montre.
- **3-2-1** : trois exemplaires, deux supports, un ailleurs.
- Le coffre **tire**, le serveur ne pousse pas : celui qui prend le serveur ne doit rien pouvoir faire aux copies.
- Un compte de lecture, un partage chiffré, un mot de passe dans un fichier fermé, une empreinte par fichier.
- Une copie automatique se lit chaque matin, parce qu'une copie ratée ne prévient pas.
:::
