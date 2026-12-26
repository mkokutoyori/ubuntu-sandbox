## Corriger : versions, correctifs, vulnérabilités

Imaginez que le fabricant de votre serrure publie un communiqué : « notre modèle 19 s'ouvre avec un trombone, voici la pièce de rechange ». Tous les cambrioleurs le lisent le jour même. Vous aussi, j'espère.

C'est exactement ce qui se passe quatre fois par an avec Oracle. Un correctif de sécurité est une bonne nouvelle pour ceux qui l'installent, et un mode d'emploi pour attaquer les autres.

### Lire un numéro de version

Au chapitre 3, je vous avais promis de revenir sur un petit « 3 ». Le voici :

{{step:ch44-version}}

La colonne `VERSION` donne la famille, `VERSION_FULL` le numéro complet. Il se lit de gauche à droite :

| Morceau | Ce qu'il dit |
|---------|--------------|
| **19** | la version majeure, celle dont on parle au café |
| **.3** | la **Release Update** (RU), le lot trimestriel de corrections |
| .0.0.0 | presque toujours des zéros, oubliez-les |

La 19.3 date d'avril 2019. C'est la première version que tout le monde a pu télécharger. La 19.4 est sortie en juillet, la 19.5 en octobre, et ainsi de suite, une par trimestre, depuis des années.

Faites le compte : notre base a manqué *tous* les rendez-vous. Voilà pourquoi ce « 3 » doit faire froncer les sourcils.

::: info
Oracle publie ses correctifs en **janvier, avril, juillet et octobre**, le troisième mardi du mois. La date est connue des années à l'avance. Un attaquant l'a dans son agenda : mettez-la dans le vôtre.
:::

### Ce qu'il y a dans la maison

`V$VERSION` donne un numéro. Pour savoir quels correctifs sont vraiment posés, on interroge l'outil qui les pose. Il s'appelle **OPatch**, et il a son propre dossier dans l'*Oracle Home* :

{{step:ch44-opatch}}

Deux lots. Le second est notre Release Update, avec son numéro : `29517242`. Le premier concerne les outils de cluster, que nous n'utilisons pas.

Que répare un tel lot ? Demandons-lui la liste :

{{step:ch44-bugs}}

Cinq cent quarante-cinq corrections, et c'était la *première*. Lisez les quelques lignes choisies. Des mots de passe laissés en clair dans des scripts, un tablespace chiffré que l'on savait déchiffrer… Chacune de ces lignes est, pour une base qui n'a pas le correctif, un petit trombone.

### Un correctif se pose en deux fois

Voici le piège classique, celui que l'on retrouve dans un audit sur deux.

Oracle vit à deux endroits. Il y a les **programmes**, dans l'Oracle Home. Et il y a le **dictionnaire**, dans la base : les vues, les paquets PL/SQL comme `DBMS_FGA`. Un correctif touche les deux, avec deux outils :

| Quoi | Où | Outil | Base |
|------|----|-------|------|
| les programmes | l'Oracle Home | `opatch` | arrêtée |
| le dictionnaire | la base | `datapatch` | ouverte |

Le dictionnaire tient son propre carnet :

{{step:ch44-registre}}

Même numéro, `29517242`, état `SUCCESS`. Les deux moitiés sont d'accord. `datapatch` fait cette comparaison pour vous :

{{step:ch44-datapatch}}

« *Binary registry* », c'est la maison. « *SQL registry* », c'est la base. Tout est aligné, il n'y a rien à faire. Vous pouvez donc le lancer sans crainte, aussi souvent que vous le voulez.

::: warning
Oublier `datapatch` ne casse rien. La base démarre, l'application marche, `opatch` affiche fièrement le nouveau numéro. Et les paquets PL/SQL défectueux sont toujours là. **Un correctif à moitié posé ressemble en tout point à un correctif posé.**
:::

### Ce que l'on n'a pas n'a pas de faille

Une faille touche toujours un composant précis. Lesquels avons-nous ?

{{step:ch44-composants}}

Notre hôtel se sert-il d'`OLAP`, de `Spatial` ou de `Multimedia` ? Jamais. Pourtant ils sont là, avec leurs comptes, leurs paquets et leurs failles. À la prochaine création de base, `dbca` vous laissera décocher ce qui ne sert pas. C'est le correctif le plus efficace du monde : il n'expire jamais.

### Lire un bulletin de sécurité

Chaque trimestre, Oracle publie une grande table, le *Critical Patch Update Advisory*, en libre accès sur son site. Une ligne par faille. Quatre colonnes suffisent pour décider :

| Colonne | La question à se poser |
|---------|------------------------|
| **CVE** | le nom de la faille, le même pour le monde entier. Est-elle déjà exploitée ? |
| **Component** | avons-nous ce composant ? |
| **Privilege required** | que faut-il déjà avoir ? Rien ? `CREATE SESSION` ? |
| **Base score** (CVSS) | la gravité, de 0 à 10 |

Le mot qui doit vous faire lever de votre chaise est *Remote exploit without authentication: Yes*. Traduction : n'importe qui, depuis le réseau, sans mot de passe.

::: question
**Un score de 9 est-il toujours plus urgent qu'un 6 ?**

Non. Un 9 dans un composant que vous n'avez pas vaut zéro. Un 6 qui ne demande que `CREATE SESSION`, sur une base où deux cents personnes l'ont, peut vous gâcher la semaine. Le score dit la gravité *en général*. À vous de regarder *chez vous*.
:::

### Le jour J

Ici, je dois être honnête avec vous. Le fichier d'un correctif se télécharge sur *My Oracle Support*, avec un contrat de support. Notre laboratoire n'en a pas : la prochaine étape sera donc une lecture, pas une manipulation. En revanche, tout ce qui se passe avant et après, nous pouvons le faire pour de vrai.

**Avant**, on tend le filet. Oracle sait poser un **point de restauration garanti** : une marque à laquelle on pourra rembobiner la base entière si la soirée tourne mal.

{{step:ch44-filet-refus}}

Aïe. « *Media recovery must be enabled* » : notre base ne conserve pas ses anciens journaux, elle les écrase (souvenez-vous du chapitre 11). Pas de journaux, pas de marche arrière. Profitons-en pour réparer cela, c'est une affaire de deux minutes, base montée mais non ouverte :

{{step:ch44-archivage}}

La base archive désormais ses journaux. C'est l'état normal d'une base de production, et la condition de toute sauvegarde sérieuse (le livre sur RMAN en fait trois cents pages). Recommençons :

{{step:ch44-filet}}

Cette fois, le filet est tendu. La dernière requête compte les objets déjà cassés : on note la réponse, pour ne pas accuser le correctif de dégâts plus anciens. Ajoutez une sauvegarde de la base, et une copie de l'Oracle Home, car le point de restauration ne protège pas les programmes.

**Pendant**, voici la partition. Lisez-la comme une recette :

```
# 1. mettre à jour l'outil lui-même (correctif 6880880), puis :
cd /chemin/du/correctif/<numéro>
$ORACLE_HOME/OPatch/opatch prereq CheckConflictAgainstOHWithDetail -ph .

# 2. arrêter tout ce qui utilise les programmes
lsnrctl stop
sqlplus / as sysdba      -->  SHUTDOWN IMMEDIATE

# 3. les programmes
$ORACLE_HOME/OPatch/opatch apply

# 4. rouvrir, puis le dictionnaire
lsnrctl start
sqlplus / as sysdba      -->  STARTUP
$ORACLE_HOME/OPatch/datapatch -verbose

# 5. recompiler ce qui a été invalidé
sqlplus / as sysdba      -->  @?/rdbms/admin/utlrp.sql
```

`opatch` a son caractère. Il refuse de travailler si on ne lui montre pas un vrai correctif, et le dit avec un code de retour non nul :

{{step:ch44-vide}}

C'est l'erreur du débutant : lancer la commande depuis le mauvais dossier.

**Après**, on reprend les vérifications de ce chapitre : `opatch lspatches`, `DBA_REGISTRY_SQLPATCH`, les objets invalides. Et on laisse l'application tourner un jour ou deux avant de retirer le filet. N'oubliez pas de le retirer ! Un point garanti retient les journaux de flashback, et finit par remplir la zone de récupération :

{{step:ch44-retrait}}

::: info
On ne pose jamais un correctif d'abord en production. On l'essaie sur une copie, celle que vous savez fabriquer avec RMAN ou Data Pump, et on y rejoue les gestes de l'hôtel : réserver, encaisser, facturer.
:::

### Et si l'on ne peut pas corriger tout de suite ?

Cela arrive. La saison de ski bat son plein, Mme Sapin refuse tout arrêt avant mars. On ne reste pas les bras croisés pour autant :

- **réduire qui peut parler à la base** : pare-feu et `TCP.VALIDNODE_CHECKING` ;
- **réduire qui a le droit d'essayer** : les comptes et les privilèges inutiles ;
- **regarder de plus près** : une politique d'audit sur le paquet concerné ;
- **écrire la date**, et le nom de la personne qui a accepté le risque.

Vous reconnaissez la liste. C'est le livre que vous êtes en train de finir ! Un correctif ferme une porte. Les autres défenses font qu'une porte ouverte ne donne pas sur le coffre.

### À vous de jouer

Écrivez un petit script, `correctifs.sh`, qui compare le numéro de la Release Update dans la maison et dans la base. S'ils diffèrent, quelqu'un a oublié `datapatch` : le script doit alerter et rendre un code d'erreur.

::: question
**Correction**

{{step:ch44-exo}}

Glissez-le dans `cron` (chapitre 15) et vous saurez, chaque matin, que les deux moitiés sont d'accord.
:::

::: remember
**Un correctif se pose en deux fois** : `opatch` pour les programmes, `datapatch` pour la base. Tant que les deux n'ont pas parlé, la faille est ouverte.

Le rythme est connu : janvier, avril, juillet, octobre.
:::

### En résumé

| Vous cherchez… | Regardez… |
|----------------|-----------|
| le numéro complet | `V$INSTANCE.VERSION_FULL`, `V$VERSION.BANNER_FULL` |
| les correctifs des programmes | `opatch lspatches`, `opatch lsinventory` |
| ce que répare un lot | `opatch lspatches -id <numéro>` |
| les correctifs du dictionnaire | `DBA_REGISTRY_SQLPATCH` |
| les composants installés | `DBA_REGISTRY` |
| l'historique des mises à jour | `DBA_REGISTRY_HISTORY` |
| les objets à recompiler | `DBA_OBJECTS` (`STATUS = 'INVALID'`) |

Vous avez maintenant tous les outils : fermer, chiffrer, masquer, surveiller, corriger. Reste une chose que l'on n'apprend pas dans une liste de commandes, garder la tête froide. Le téléphone va sonner cette nuit.
