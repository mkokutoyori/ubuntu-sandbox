## Et maintenant ?

Vous souvenez-vous du premier chapitre ? Nous nous demandions *pourquoi* sauvegarder, et le mot « RMAN » ne vous disait peut-être rien. Regardez le chemin parcouru.

Vous savez ce qu'il y a sous le capot d'une base Oracle. Vous savez la sauvegarder, en entier ou par morceaux, automatiquement, et vérifier que ces sauvegardes valent quelque chose. Vous savez retrouver un fichier, un bloc, une table, un serveur entier. Vous savez remonter le temps, cloner une base, et en tenir une seconde prête à prendre la relève.

Franchement, tous les administrateurs de bases de données ne peuvent pas en dire autant.

### Les dix règles à garder

S'il ne devait vous rester qu'une page de ce cours, ce serait celle-ci. Photocopiez-la.

1. **Une sauvegarde jamais restaurée n'est pas une sauvegarde.** C'est un espoir.
2. Une base qui compte est en **`ARCHIVELOG`**. Sans discussion.
3. La sauvegarde ne dort **jamais** sur le même disque que la base, ni dans le même bâtiment.
4. **`CONTROLFILE AUTOBACKUP ON`**, partout, tout de suite.
5. On sauvegarde les journaux **souvent** : leur fréquence, c'est votre RPO.
6. Un script sans surveillance finit toujours par ne plus tourner. Contrôlez la **date** du dernier succès.
7. Avant de réparer, on **regarde**. Avant d'effacer, on **copie**.
8. On choisit le **plus petit geste** qui suffit : un bloc avant un fichier, un fichier avant la base.
9. Une base de secours protège des **pannes**, le Flashback des **erreurs**, les sauvegardes de **tout le reste**. Il faut les trois.
10. Après un `OPEN RESETLOGS` ou un sauvetage : **nouvelle sauvegarde**.

### Dans la vraie vie

Le simulateur vous a menti sur un seul point : la peur. Une vraie panne a lieu à 3 heures du matin, sur une base de deux téraoctets, avec un directeur au téléphone. Voici de quoi vous y préparer :

- **Écrivez votre procédure**, sur papier, avec le DBID, les chemins et les numéros à appeler.
- **Entraînez-vous tous les trimestres** : restaurez sur un serveur de test, chronomètre en main. C'est la seule façon de connaître votre RTO.
- **Lisez la documentation d'Oracle.** Le *Backup and Recovery User's Guide* vous aurait paru illisible il y a vingt-huit chapitres. Rouvrez-le, vous serez surpris.
- **Vérifiez votre licence** avant d'activer une option : Active Data Guard, la compression avancée et le chiffrement des sauvegardes sur disque se paient.

### Pour aller plus loin

Il reste des territoires que nous n'avons pas explorés :

| Le sujet | En un mot |
|---|---|
| **ASM** | Oracle gère lui-même ses disques, avec leurs copies en miroir |
| **RAC** | plusieurs serveurs ouvrent la même base en même temps |
| **Le Data Guard Broker** | `DGMGRL` bascule en une seule ligne, et peut même le faire tout seul |
| **L'architecture multitenant** | une base qui en contient plusieurs, et des sauvegardes par base enfant |
| **Les bandes et le nuage** | RMAN écrit aussi ailleurs que sur un disque, avec un canal `SBT_TAPE` |

::: question
Et le Refuge, que devient-il ?
:::

Très bien, merci. La mairie a signé, Inès a appris à relancer l'application, et `srv-ora` a deux disques neufs. Quant à Bernard, il a insisté pour lire ce cours, en entier. Hier soir, il a levé la main en réunion :

— Dites… nos sauvegardes, quand les a-t-on **restaurées** pour la dernière fois ?

Il y a eu un silence. Puis tout le monde a souri.

Bonnes sauvegardes, et surtout, bonnes restaurations !
