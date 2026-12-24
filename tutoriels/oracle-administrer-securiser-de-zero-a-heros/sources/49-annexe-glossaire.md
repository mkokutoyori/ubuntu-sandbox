## Annexe D : glossaire

Les mots que l'on emploie sans y penser, et que l'on n'ose plus demander au bout de trois mois. Le numéro du chapitre est entre parenthèses.

**Audit fin (FGA)** : une surveillance posée sur une colonne ou une condition précise, qui peut sonner une alarme (42).

**Audit unifié** : la piste unique où la base note qui a fait quoi (41).

**AWR** : l'album photo des performances. Une photo par heure, que l'on compare ensuite (19).

**Bloc** : la plus petite portion qu'Oracle lit ou écrit, 8 Ko en général (10).

**Dictionnaire** : les tables où Oracle décrit la base elle-même. On les lit à travers les vues `DBA_…` (5).

**Extent** : une poignée de blocs voisins, donnée d'un coup à une table (10).

**Instance** : la mémoire et les processus qui font vivre la base. Elle s'arrête et repart ; la base, elle, reste sur le disque (3).

**Journal d'alerte** : le journal de bord de l'instance. Le premier endroit où regarder quand tout va mal (14).

**Journaux de reprise (redo)** : le cahier où chaque changement est écrit avant d'être rangé (11).

**Keystore** : le coffre qui contient les clés de chiffrement. Sans lui, les données chiffrées sont perdues, pour tout le monde (34).

**Listener** : le portier. Il reçoit les appels du réseau et les conduit à la base (12).

**Moindre privilège** : ne donner que ce qui est nécessaire, et rien de plus (29).

**Plan d'exécution** : le chemin qu'Oracle choisit pour répondre à une requête (17).

**Politique** : une règle attachée à une table. Elle filtre des lignes (32), masque des colonnes (33) ou note des gestes (41).

**Privilège** : le droit de faire un geste. Privilège *système* pour un geste général, privilège *objet* pour un geste sur une table donnée (26).

**Profil** : les règles de mot de passe et de consommation d'un compte (25).

**Quota** : la place qu'un compte peut occuper dans un tablespace (9).

**Rôle** : un trousseau de privilèges, que l'on donne d'un bloc (27).

**Schéma** : l'ensemble des objets d'un compte (5).

**Segment** : tout l'espace occupé par une table ou un index (10).

**Service** : le nom sous lequel la base se présente au réseau (12).

**Session** : une connexion en cours, de l'arrivée au départ (13).

**SPFILE** : le fichier où sont écrits les réglages du prochain démarrage (8).

**Statistiques** : ce qu'Oracle croit savoir de vos tables. S'il se trompe, il choisit mal son chemin (18).

**`SYS`** : le propriétaire de la base. On lui obéit, donc on se méfie : on ne travaille pas avec lui tous les jours (28).

**Tablespace** : un espace de rangement, fait d'un ou plusieurs fichiers (9).

**TDE** : le chiffrement des fichiers de la base. Invisible pour les comptes autorisés, infranchissable pour qui vole le disque (34).

**UNDO** : la mémoire des anciennes valeurs. Elle permet d'annuler, et de lire le passé récent (11).

**VPD** : une politique qui ajoute, en silence, une condition à chaque requête (32).

**Vue** : une requête à qui l'on a donné un nom, et que l'on interroge comme une table (31).
