## Exporter et importer avec Data Pump

L'école hôtelière d'à côté aimerait travailler sur de vraies chambres et de vrais séjours. Mme Sapin est d'accord. Vous n'allez tout de même pas recopier soixante mille lignes à la main.

Il nous faut un carton de déménagement : on y range un morceau de la base, on le ferme, on l'ouvre ailleurs. Chez Oracle, le carton s'appelle un **dump**, et le déménageur, **Data Pump**. Il tient en deux commandes, tapées dans le terminal et non dans SQL\*Plus : `expdp` pour emballer, `impdp` pour déballer.

### Le quai de chargement

Premier réflexe à prendre : c'est **le serveur** qui emballe, pas votre poste. Le fichier sera écrit sur la machine de la base, par le processus Oracle. On prépare donc un dossier là-bas :

{{step:ch20-dossier}}

`-m 700` réserve le dossier au compte `oracle`. Vous verrez à la fin du chapitre pourquoi je ne plaisante pas avec ce détail.

Ensuite, on présente ce dossier à la base. Elle ne manipule jamais un chemin directement : elle veut un nom, un objet `DIRECTORY`, sur lequel on peut donner des droits.

{{step:ch20-directory}}

Le compte `hotel` a désormais le droit de lire et d'écrire dans `HOTEL_EXPORTS`, et nulle part ailleurs sur le disque.

### Combien de place ?

Avant de remplir un disque, demandons un devis :

{{step:ch20-estimer}}

`estimate_only=yes` ne produit aucun fichier. Le total additionne la place occupée par les tables ; le vrai fichier sera généralement plus petit, car il ne contient pas les blocs vides.

### Emballer

{{step:ch20-exporter}}

C'est long, mais régulier. Trois morceaux à repérer :

1. `Starting "HOTEL"."SYS_EXPORT_SCHEMA_01"` : Data Pump crée un vrai travail, avec un nom. `SCHEMA`, parce que sans autre consigne il emporte **tout le schéma** de celui qui se connecte.
2. Les lignes `Processing object type` : les tables, les index, les contraintes, les droits, les statistiques. Un schéma n'est pas qu'un tas de lignes.
3. Les lignes `. . exported` : chaque table, sa taille, son nombre de lignes. C'est cette liste qu'il faut comparer à ce que vous attendiez.

Et la toute dernière ligne, celle qui compte : `successfully completed`.

::: warning
J'écris le mot de passe dans la commande pour garder des exemples courts. Sur un vrai serveur, ne le faites pas : il reste dans l'historique du shell et s'affiche dans la liste des processus. Tapez `expdp hotel directory=…`, sans mot de passe, et Data Pump vous le demandera.
:::

{{step:ch20-fichiers}}

Le carton d'un côté, le journal de l'autre. Gardez toujours les deux ensemble.

::: question
Et si quelqu'un modifie la base pendant l'export ?
:::

Chaque table est cohérente, mais deux tables peuvent être photographiées à quelques minutes d'écart : une facture sans son client, par exemple. Sur une base en activité, ajoutez `flashback_time=systimestamp` : toutes les tables seront lues telles qu'elles étaient à la même seconde, grâce à l'undo du chapitre 11.

### Quand le carton est un semi-remorque

Notre export tient en quelques secondes. Sur une base de production, il peut durer des heures, et une question se pose vite : peut-on fermer son terminal ?

Oui. Le travail ne se fait pas dans votre fenêtre, il se fait dans la base. `expdp` n'est qu'un spectateur qui recopie les messages à l'écran. Si votre connexion tombe, l'export continue. Pour revenir vous asseoir dans la salle, il suffit du nom de la première ligne :

```
$ expdp hotel attach=SYS_EXPORT_SCHEMA_01
```

Vous obtenez alors une petite invite, `Export>`, qui comprend quelques mots :

| Vous tapez… | Il se passe… |
|-------------|--------------|
| `STATUS` | l'avancement s'affiche, table par table |
| `CONTINUE_CLIENT` | les messages défilent à nouveau |
| `STOP_JOB` | le travail s'arrête proprement, on pourra le reprendre |
| `START_JOB` | il reprend là où il en était |
| `KILL_JOB` | tout est abandonné, les fichiers sont effacés |

La combinaison Ctrl-C, pendant un export, mène à cette même invite : elle n'arrête rien. C'est déroutant la première fois, et très rassurant ensuite.

### L'accident

Un bon carton se teste. Supprimons les factures. Vraiment, sans passer par la corbeille :

{{step:ch20-accident}}

Respirez. On déballe **une seule** table :

{{step:ch20-importer}}

{{step:ch20-retour}}

Les cinq factures sont revenues, avec leur clé primaire, le lien vers leurs réservations et leurs statistiques.

::: error
Data Pump **n'est pas une sauvegarde**. Le carton contient les factures telles qu'elles étaient au moment de l'export. Tout ce qui a été saisi depuis est perdu, et rien ne permet d'avancer jusqu'à la seconde qui précède l'accident. Pour cela, il faut l'outil de sauvegarde d'Oracle, RMAN, et les journaux archivés. C'est un métier à part entière, auquel un autre livre de cette collection est consacré : « RMAN de zéro à héros ». Un export est un excellent complément, jamais un remplaçant.
:::

### Quand la table existe déjà

Une erreur que vous rencontrerez tôt ou tard :

{{step:ch20-existe}}

`ORA-39151` : la table `CLIENTS` existe, Data Pump n'y touche pas. Prudent ! Le paramètre `table_exists_action` lui dit quoi faire à la place :

| Valeur | Effet |
|--------|-------|
| `skip` | ne rien faire (le choix par défaut) |
| `append` | ajouter les lignes à celles qui existent |
| `truncate` | vider la table, puis la remplir |
| `replace` | supprimer la table et la recréer |

Relisez les deux dernières lignes avant de les utiliser un vendredi soir.

### Lire l'étiquette sans ouvrir le carton

Vous recevez un fichier d'un collègue. Que contient-il ? `sqlfile` écrit dans un fichier texte tous les ordres que l'import *exécuterait*, sans rien importer :

{{step:ch20-sqlfile}}

`grep -c` compte les lignes qui contiennent `CREATE TABLE`. Vous pouvez ouvrir `hotel.sql` et tout lire tranquillement.

### Livrer l'école

L'école n'a pas à travailler dans le schéma de l'hôtel. On lui en crée un :

{{step:ch20-compte-ecole}}

Puis on déballe, en changeant l'adresse sur le carton. `remap_schema=hotel:ecole` se lit « ce qui appartenait à `hotel` appartiendra à `ecole` » :

{{step:ch20-copier}}

C'est Tom, l'administrateur, qui lance l'import : écrire chez quelqu'un d'autre demande des droits que `hotel` n'a pas. Remarquez aussi que nous ne livrons que **deux tables**. Ni les clients, ni leurs cartes bancaires, ni les factures.

{{step:ch20-verifier}}

Il existe un cousin, `remap_tablespace=hotel_data:users`, pour le cas où l'autre base n'a pas les mêmes tablespaces.

### Le carton est transparent

Dernière démonstration. `strings` affiche les morceaux de texte lisibles d'un fichier binaire. Aucun mot de passe Oracle, aucun compte dans la base, juste le fichier :

{{step:ch20-curieux}}

Anne Dupin est dedans, en clair. Son adresse et sa carte bancaire aussi.

::: error
Un dump contient **toutes vos données, sans aucune protection**. Les comptes, les rôles et les droits que vous réglez avec soin dans la base n'existent plus une fois le fichier copié sur une clé USB. Dossier fermé (`700`), transfert chiffré, suppression dès que possible. Data Pump sait chiffrer ses fichiers (`encryption_password`), mais cela demande l'option payante *Advanced Security*.
:::

Joignons le geste à la parole. L'école est livrée, le carton n'a plus de raison d'être :

{{step:ch20-menage}}

Les journaux restent : ils racontent ce qui est parti, sans rien révéler des clients.

### À vous de jouer

Le comptable veut les clients et les réservations à venir, celles dont l'arrivée est prévue à partir du 28 décembre 2026. Produisez un fichier `semaine.dmp` qui ne contient que cela. Deux indices : le paramètre `query` accepte une clause `WHERE`, et une commande longue se range très bien dans un **fichier de paramètres** (`parfile`).

#### Correction

{{step:ch20-exo}}

Un paramètre par ligne, et plus de guillemets à protéger du shell. Le fichier se garde, se relit et se rejoue le mois prochain. Un planificateur vous vient à l'esprit ? Relisez le chapitre 15 : un job de type `EXECUTABLE` ferait très bien l'affaire.

### En résumé

- `expdp` emballe, `impdp` déballe. Les fichiers sont écrits **sur le serveur**, dans un `DIRECTORY`.
- Sans précision, on emporte tout son schéma. `tables=` et `query=` choisissent, `remap_schema=` change le propriétaire.
- `table_exists_action` décide de ce qui arrive aux tables déjà présentes.
- Un export n'est pas une sauvegarde : il s'arrête à l'heure de l'export.
- Un dump est lisible par quiconque met la main dessus.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| les dossiers connus de la base | `DBA_DIRECTORIES` |
| le résultat d'un export | son fichier `.log`, dernière ligne |
| le contenu d'un dump | `impdp … sqlfile=` |
| un travail en cours | `DBA_DATAPUMP_JOBS` |
| toutes les options | `expdp help=yes` |
