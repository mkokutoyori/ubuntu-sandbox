## Les fichiers illisibles : TDE

Depuis trois chapitres, nous posons des filtres et des masques. Tous ont un point commun : ils agissent quand quelqu'un interroge la base. Mais que se passe-t-il si quelqu'un **ne l'interroge pas** ?

Essayons. Pas de `SELECT`, pas de mot de passe Oracle. Juste la commande Linux `strings`, qui cherche du texte lisible dans un fichier :

{{step:ch34-voler}}

Voilà. Les vues, VPD, le marqueur noir : rien de tout cela n'a servi. Le numéro de carte d'Anne Dupin dort en toutes lettres dans un fichier. Il suffit d'une copie du disque, d'une vieille sauvegarde oubliée dans un tiroir, ou d'un disque remplacé et jeté à la poubelle.

(La commande `ALTER SYSTEM CHECKPOINT`, vue au chapitre 3, force simplement Oracle à écrire tout de suite les blocs dans les fichiers.)

### Un coffre, et une clé dans le coffre

**TDE**, pour *Transparent Data Encryption*, chiffre les données au moment où elles partent vers le disque, et les déchiffre au moment où elles reviennent en mémoire. « Transparent » veut dire que vos requêtes ne changent pas d'une virgule.

Le mécanisme utilise deux clés, comme dans une agence bancaire :

- la **clé du tablespace** chiffre les blocs. Elle est rangée dans la base, juste à côté des données ;
- la **clé maître** (*master key*) chiffre la clé du tablespace. Elle, elle est rangée **ailleurs** : dans un petit fichier à part, le **coffre** (*keystore*, que l'on appelle aussi *wallet*, portefeuille).

::: question
**Pourquoi deux clés ? Une seule ne suffirait pas ?**

Elle suffirait, mais imaginez le jour où il faut la changer. Avec une seule clé, vous devriez relire et réécrire chaque bloc de la base. Avec deux, on change la clé maître, et on ne rechiffre qu'une chose minuscule : la clé du tablespace. C'est comme changer le code du coffre plutôt que toutes les serrures de l'hôtel.
:::

::: warning
**TDE est une option payante** (*Advanced Security*) de l'Enterprise Edition, tout comme Data Redaction. Rien ne vous empêchera de taper les commandes, mais la facture arrivera un jour. Demandez avant.
:::

### Fabriquer le coffre

Où Oracle s'attend-il à le trouver ? Une vue répond :

{{step:ch34-etat}}

`NOT_AVAILABLE` : il a regardé, et il n'y a rien. Créons d'abord le dossier, lisible par `oracle` et par personne d'autre :

{{step:ch34-dossier}}

Puis le coffre lui-même, protégé par un mot de passe, et ouvrons-le :

{{step:ch34-creer}}

`OPEN_NO_MASTER_KEY` : le coffre est ouvert, mais il est vide. Mettons-y une clé maître :

{{step:ch34-cle}}

Oracle fabrique la clé tout seul, au hasard : vous ne la verrez jamais. Le mot de passe, lui, sert à ouvrir le coffre. `WITH BACKUP` est obligatoire : avant de toucher au coffre, Oracle en garde une copie.

{{step:ch34-fichiers}}

Ce fichier `ewallet.p12` est minuscule. C'est pourtant, à partir de maintenant, le fichier le plus précieux de tout le serveur. Gardez cette phrase en tête, nous y reviendrons.

### Chiffrer le tablespace

{{step:ch34-chiffrer}}

`ONLINE` : pendant le travail, l'hôtel continue de tourner. Oracle recopie chaque fichier en version chiffrée, puis efface l'ancien en le remplissant de zéros. (Prévoyez donc la place d'une copie du plus gros fichier.)

Refaisons le voleur :

{{step:ch34-revoler}}

Zéro. Et du côté d'Odile ?

{{step:ch34-transparent}}

Rien n'a changé. C'est tout l'intérêt, et c'est aussi la limite : **TDE ne protège pas contre quelqu'un qui est connecté**. Pour Oracle, Odile a le droit de lire, donc on déchiffre pour elle. TDE garde les fichiers ; ce sont les droits, VPD et les masques qui gardent les données contre les utilisateurs.

::: info
**Et pour une seule colonne ?**

On peut aussi ne chiffrer qu'une colonne : `ALTER TABLE … MODIFY (carte ENCRYPT)`. C'est l'ancienne façon de faire. Elle a des défauts : une colonne chiffrée avec *sel* ne peut pas être indexée, et la valeur reste chiffrée en mémoire, donc on la déchiffre à chaque lecture. Sauf cas particulier, chiffrez le tablespace entier.
:::

### Oh non, plus personne ne peut entrer !

Trois jours plus tard, le serveur redémarre pour une mise à jour de Linux.

{{step:ch34-redemarrer}}

La base est ouverte, mais le **coffre est fermé**. Il s'est refermé avec l'arrêt, et personne n'est venu taper son mot de passe. La base sait que les données sont là ; elle ne sait plus les lire.

Pire encore, essayons d'entrer avec le compte de Karim :

{{step:ch34-karim-dehors}}

Il n'arrive même pas à se connecter ! Lisez le message de bas en haut, comme d'habitude. `ORA-28365` : le coffre est fermé. Qui lisait la table ? Notre procédure `OUVRIR_SESSION`, celle du chapitre 32. Et qui l'a appelée ? Le déclencheur de connexion. Une petite commodité, deux chapitres plus tôt, vient de fermer la porte de l'hôtel entier. `SYS`, lui, entre toujours : Oracle laisse passer les administrateurs quand un déclencheur de connexion échoue, précisément pour qu'ils puissent réparer.

Réparons :

{{step:ch34-ouvrir}}

### Un coffre qui s'ouvre tout seul

Se lever à trois heures du matin pour taper un mot de passe, très peu pour nous. Oracle propose un coffre à **ouverture automatique** :

{{step:ch34-auto}}

Un second fichier est apparu dans le dossier, `cwallet.sso`. Il contient les mêmes clés, sans mot de passe, et Oracle l'ouvre au besoin.

::: question
**Attendez… un coffre sans mot de passe, posé à côté de ce qu'il protège ? N'est-ce pas laisser la clé sous le paillasson ?**

Un peu, oui. Celui qui vole le disque entier emporte les données **et** le coffre. C'est un choix à faire en connaissance de cause :

- **avec mot de passe** : plus sûr, mais quelqu'un doit être là à chaque démarrage ;
- **automatique** : la base redémarre seule, mais le fichier `cwallet.sso` doit être surveillé de près.

La plupart des entreprises choisissent le second, en rangeant le coffre sur un autre disque que les données. Une variante, `LOCAL AUTO_LOGIN`, donne un coffre qui ne s'ouvre que sur ce serveur-là.
:::

::: error
**Ne rangez jamais le coffre avec les sauvegardes de la base.**

C'est l'erreur la plus répandue. Une bande qui contient à la fois les données chiffrées et `cwallet.sso` est une bande en clair, avec une étape de plus.
:::

### Le jour où l'on perd le coffre

Au premier chapitre, nous nous demandions ce qui arrive si l'on chiffre tout et que l'on perd la clé. Voyons cela, mais prenons d'abord nos précautions : une copie du coffre, dans un autre dossier. (Dans la vraie vie : sur une autre machine, dans un autre bâtiment.)

{{step:ch34-copie-dossier}}

{{step:ch34-copie}}

`FORCE KEYSTORE` ouvre pour un instant le coffre à mot de passe, car c'est le coffre automatique qui est ouvert en ce moment, et lui ne sait que lire.

Et maintenant, la catastrophe. Quelqu'un fait du ménage :

{{step:ch34-perdre}}

Le plus sournois est que… rien ne se passe. La clé est encore en mémoire, l'hôtel travaille normalement. On ne découvrira le désastre qu'au prochain redémarrage :

{{step:ch34-perdu}}

Il n'y a **rien** à faire. Pas de commande secrète, pas de support technique, pas de mot de passe de secours. RMAN ne vous aidera pas non plus : ses sauvegardes contiennent les mêmes blocs, chiffrés par la même clé. Fabriquer un coffre neuf ne servirait à rien, la clé serait différente. Sans la copie, l'hôtel aurait perdu ses clients, ses réservations et ses factures.

Heureusement, nous avons la copie :

{{step:ch34-retrouver}}

{{step:ch34-revenir}}

::: remember
**Perdre le coffre, c'est perdre les données.**

Copiez-le après **chaque** changement de clé. Rangez la copie loin des sauvegardes de la base. Et notez le mot de passe dans un endroit où une autre personne que vous pourra le trouver.
:::

### Les copies aussi sont protégées… presque toutes

Les sauvegardes RMAN copient les blocs tels qu'ils sont sur le disque. Donc :

{{step:ch34-rman}}

Zéro : voilà l'objection du chapitre 28 réglée. Celui qui emporte la sauvegarde n'emporte rien de lisible.

Data Pump, lui, ne copie pas des blocs. Il lit les **lignes**, comme un utilisateur :

{{step:ch34-datapump}}

Lisez bien l'avertissement `ORA-39173` : les données étaient chiffrées, elles ne le sont plus dans le fichier d'export. L'export a réussi, alors beaucoup de gens ne regardent pas cette ligne. Demandez toujours un export chiffré, avec son propre mot de passe :

{{step:ch34-datapump-chiffre}}

À l'écran, le mot de passe est remplacé par des étoiles. Il reste malheureusement visible dans l'historique de votre terminal. Nous avons aussi effacé le premier export, bien sûr : un fichier en clair oublié annule tout le travail du chapitre.

### À vous de jouer

L'auditeur demande que la clé maître change une fois par an. Créez une nouvelle clé, avec l'étiquette `cle 2027`, alors que le coffre automatique est ouvert. Affichez ensuite les clés du coffre avec `V$ENCRYPTION_KEYS`, et vérifiez que les clients sont toujours lisibles.

::: question
**Correction**

{{step:ch34-exo}}

La commande est immédiate, même sur une base énorme : seule la clé du tablespace a été rechiffrée. L'ancienne clé **reste** dans le coffre, et il ne faut surtout pas l'enlever, car vos anciennes sauvegardes en ont encore besoin. Regardez enfin la colonne `BACKED_UP` : `NO` pour la nouvelle clé. Vous savez ce qu'il vous reste à faire…
:::

### En résumé

- TDE chiffre les fichiers de données, les journaux et les sauvegardes RMAN. Les requêtes ne changent pas.
- Il ne protège pas contre un utilisateur connecté : ce travail revient aux droits, à VPD et aux masques.
- La clé maître vit dans un coffre, hors de la base. Un coffre à mot de passe se referme à chaque arrêt ; un coffre automatique s'ouvre seul.
- Coffre perdu, données perdues. Copiez-le, et jamais à côté des sauvegardes.
- Un export Data Pump sort les données en clair, sauf avec `ENCRYPTION_PASSWORD`.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| l'état et l'emplacement du coffre | `V$ENCRYPTION_WALLET` |
| les clés maîtres, leur date et leur sauvegarde | `V$ENCRYPTION_KEYS` |
| les tablespaces chiffrés et leur algorithme | `V$ENCRYPTED_TABLESPACES`, `DBA_TABLESPACES.ENCRYPTED` |
| les colonnes chiffrées | `DBA_ENCRYPTED_COLUMNS` |
| le déroulement d'un chiffrement en ligne | le journal d'alerte (chapitre 14) |
