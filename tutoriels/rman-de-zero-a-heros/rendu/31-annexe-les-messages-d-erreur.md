## Annexe C : les messages d'erreur, et quoi en faire

RMAN empile ses erreurs. **Lisez la pile de bas en haut** : les lignes du haut (`RMAN-03002`, « la commande a échoué ») disent *que* ça n'a pas marché, celles du bas disent *pourquoi*.

### Au démarrage et à l'ouverture

| Le message | Ce qu'il veut dire | Le remède | Chap. |
|---|---|---|---|
| `ORA-01078` | aucun fichier de paramètres trouvé | restaurer le SPFILE | 20 |
| `ORA-01034` | l'instance n'est pas démarrée | `STARTUP` | 26 |
| `ORA-00205` | fichier de contrôle illisible | lire le journal d'alerte, recopier le jumeau ou restaurer | 20 |
| `ORA-00214` | deux copies du fichier de contrôle d'âge différent | copier la plus récente (nommée en premier) sur l'autre | 20 |
| `ORA-01157`, `ORA-01110` | un fichier de données est introuvable | `RESTORE` puis `RECOVER` de ce fichier | 17 |
| `ORA-01113` | le fichier est là, mais en retard | `RECOVER` | 16 |
| `ORA-01589` | il faut choisir comment ouvrir | `ALTER DATABASE OPEN RESETLOGS` | 19 |
| `ORA-10456` | la base de secours est en train d'appliquer | suspendre l'application, puis ouvrir | 26 |

### Pendant que la base tourne

| Le message | Ce qu'il veut dire | Le remède | Chap. |
|---|---|---|---|
| `ORA-00257` | plus de place pour archiver, tout est figé | sauvegarder puis effacer des journaux | 4 |
| `ORA-00376` | le fichier est hors ligne | le récupérer, puis `ONLINE` | 17 |
| `ORA-01116` | le fichier a disparu sous une base ouverte | `RESTORE` puis `RECOVER` | 17 |
| `ORA-01578` | un bloc est corrompu | `RECOVER … BLOCK` | 21 |
| `ORA-03113` | l'instance est morte pendant votre commande | journal d'alerte | 22 |
| `ORA-16000` | on écrit dans une base en lecture seule | se connecter à la primaire | 26 |

### Dans RMAN

| Le message | Ce qu'il veut dire | Le remède | Chap. |
|---|---|---|---|
| `RMAN-00558` | faute de frappe dans la commande | lire la ligne suivante, qui montre où | 14 |
| `RMAN-06004`, `RMAN-20001` | base inconnue du catalogue | `REGISTER DATABASE` | 23 |
| `RMAN-06023` | aucune sauvegarde utilisable pour ce fichier | cataloguer les pièces, vérifier l'incarnation | 18 |
| `RMAN-06054` | il réclame un journal qui n'existe pas | s'il est vraiment perdu : `UNTIL SEQUENCE` et `RESETLOGS` | 22 |
| `RMAN-06059` | un journal attendu n'est plus sur le disque | `CROSSCHECK ARCHIVELOG ALL` | 22 |
| `RMAN-06172` | aucune sauvegarde automatique trouvée | donner le DBID et le bon `FORMAT` | 20 |
| `RMAN-05501`, `RMAN-05001` | `DUPLICATE` écraserait des fichiers de la source | convertir les noms, ou `NOFILENAMECHECK` si c'est un autre serveur | 25 |
| `RMAN-08120` | journal gardé : la base de secours ne l'a pas appliqué | relancer l'application | 26 |
| `RMAN-08138` | journal gardé : pas encore sauvegardé | `BACKUP ARCHIVELOG ALL` | 8 |
| `ORA-19504`, `ORA-27040` | impossible de créer la pièce | vérifier que le répertoire existe et ses droits | 6 |
| `ORA-19566` | trop de blocs corrompus pour sauvegarder | réparer les blocs d'abord | 21 |
| `ORA-19870`, `ORA-19505` | impossible de lire une pièce | `CROSSCHECK`, puis une autre sauvegarde | 18 |

::: remember
Un numéro que vous ne trouvez pas ici ? Sur un vrai serveur Oracle (le simulateur ne l'a pas), la commande `oerr` connaît tous les messages d'Oracle, avec leur cause et leur remède : `oerr ora 1578`, `oerr rman 6054`.
:::
