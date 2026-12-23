## Une base de secours, toujours prête

Jusqu'ici, à chaque catastrophe, vous avez **restauré**. Vous le faites bien, et vite. Mais il y a une question que je vous ai laissée de côté depuis le début :

::: question
Et si c'est le serveur tout entier qui prend feu ? Il faut en acheter un autre, installer Linux, installer Oracle, puis recopier la base… Pendant ce temps, qui répond aux familles ?
:::

Personne. Une grosse base peut demander une journée de restauration, et votre commande `RESTORE` n'y changera rien : les octets doivent bien traverser les câbles.

La réponse est toute simple à énoncer : ayons une **deuxième base, déjà restaurée, qui suit la première en permanence**. Le jour où la première disparaît, on ne restaure rien, on change de base. Chez Oracle, cela s'appelle **Data Guard**, et vous savez déjà faire les trois quarts du travail. Je vous le prouve tout de suite.

### Le principe tient en une phrase

> La base de secours est une base en récupération, qui ne termine jamais.

Souvenez-vous du chapitre 16 : `RECOVER` rejoue les journaux archivés, l'un après l'autre, puis s'arrête quand il n'y en a plus. Imaginez maintenant qu'il ne s'arrête pas, et qu'il **attende le suivant**. Il suffit alors de lui envoyer chaque nouveau journal dès qu'il est fermé.

```
   srv-ora                                       srv-secours
   PRIMAIRE                                      SECOURS
   ┌──────────────┐                              ┌──────────────┐
   │ base ouverte │                              │ base montée  │
   │ on travaille │                              │ elle attend  │
   └──────┬───────┘                              └──────▲───────┘
          │ journal 12 fermé                            │ rejoué
          ▼                                             │
     archivelog  ─────────  par le réseau  ─────────►  archivelog
```

Le vocabulaire, maintenant :

| Terme | Chez nous | Son rôle |
|---|---|---|
| base **primaire** (*primary*) | `srv-ora` | celle où l'on travaille |
| base **de secours** (*physical standby*) | `srv-secours` | celle qui rejoue les journaux |
| **transport** | | l'envoi des journaux de l'une à l'autre |
| **application** (*apply*) | | leur relecture, par un processus nommé `MRP` |

::: info
Au chapitre 25, nous avons fabriqué une copie qui avait sa propre identité. Ici, c'est l'inverse : la base de secours doit être **la même base**, avec le même nom et le même DBID, sans quoi les journaux de l'une n'auraient aucun sens pour l'autre.
:::

### Premier préparatif : tout écrire dans le journal

Si la base de secours ne connaît du monde que les journaux, alors tout ce qui échappe au journal lui échappe aussi. Or certaines opérations ont le droit de ne pas s'y inscrire, pour aller plus vite : c'est l'option `NOLOGGING`. Nous allons le leur interdire :

{{step:ch26-force}}

`ARCHIVELOG` : c'est fait depuis le chapitre 4. `FORCE_LOGGING` vaut `YES` : plus personne ne pourra écrire en cachette.

### Deuxième préparatif : se connaître

Les deux bases vont se parler dans les deux sens. Il faut donc une adresse pour chacune, **sur chacun des serveurs** :

{{step:ch26-adresses-ora}}

{{step:ch26-adresses-secours}}

L'autre difficulté est plus subtile. Les deux bases porteront le même nom, `ORCL`. Comment les distinguer dans une conversation ? Avec un second nom, `DB_UNIQUE_NAME`, qui, lui, est différent pour chacune :

| Paramètre | sur `srv-ora` | sur `srv-secours` |
|---|---|---|
| `DB_NAME` | `ORCL` | `ORCL` |
| `DB_UNIQUE_NAME` | `ORCL` | `SECOURS` |
| `LOG_ARCHIVE_CONFIG` | `DG_CONFIG=(ORCL,SECOURS)` | `DG_CONFIG=(ORCL,SECOURS)` |

Le troisième paramètre est la liste des membres de la famille. Une base refuse les journaux d'une inconnue.

L'instance de `srv-secours` est éteinte depuis la fin du chapitre 25, et elle croit encore s'appeler `ESSAI`. Rebaptisons-la, puis laissons-la en `NOMOUNT` :

{{step:ch26-nomount}}

### Fabriquer la base de secours

Vous connaissez déjà la commande. Un seul mot change, ou plutôt deux : `FOR STANDBY`.

{{step:ch26-duplicate}}

Avez-vous remarqué ce qui **manque**, par rapport au chapitre 25 ? Il n'y a pas de `database opened`. Et ailleurs, regardons les lignes où RMAN parle de *standby* :

{{step:ch26-differences}}

RMAN a rapporté un fichier de contrôle spécial, **de secours**, puis il a monté la base avec. Il n'a pas fabriqué de nouveau DBID, pas changé le nom, pas fait d'`OPEN RESETLOGS`. Comparons les deux bases, d'abord sur `srv-ora` :

{{step:ch26-role-ora}}

Puis sur `srv-secours` :

{{step:ch26-role-secours}}

Même nom, même DBID, mais un **rôle** différent. Retenez cette colonne, `DATABASE_ROLE` : c'est la première chose que l'on demande à une base Data Guard.

::: remember
`DUPLICATE … TO nom` fabrique une base **indépendante**. `DUPLICATE … FOR STANDBY` fabrique une base **de secours** : la même, dans un autre rôle, montée et non ouverte.
:::

### Le transport

La primaire doit savoir où expédier ses journaux. Vous avez déjà rencontré `LOG_ARCHIVE_DEST_1` au chapitre 8 : c'est le répertoire d'archivage. Il existe une destination 2, 3, 4… jusqu'à 31, et une destination peut être une **autre base** :

{{step:ch26-transport}}

Décortiquons cette longue valeur :

| Morceau | Ce qu'il veut dire |
|---|---|
| `SERVICE=secours` | l'adresse, prise dans le `tnsnames.ora` |
| `ASYNC` | n'attends pas la réponse pour rendre la main aux utilisateurs |
| `VALID_FOR=(ONLINE_LOGFILES,PRIMARY_ROLE)` | n'expédie que lorsque tu es la primaire |
| `DB_UNIQUE_NAME=SECOURS` | à qui tu parles |

La dernière commande a fermé le journal en cours, pour qu'il y ait quelque chose à envoyer. La vue `V$ARCHIVE_DEST_STATUS` nous dit ce qui s'est passé :

{{step:ch26-etat}}

`VALID` : le journal est parti. Mais `APPLIQUE` vaut 0. Allons voir en face :

{{step:ch26-recu}}

La colonne `REGISTRAR` dit qui a déposé chaque journal. `SRMN`, c'est RMAN, pendant la duplication. `RFS`, c'est le processus qui **reçoit** les journaux de la primaire. Le dernier est bien arrivé, mais personne ne l'a rejoué : `NO`.

### L'application

C'est normal : nous n'avons pas encore demandé à la base de secours de travailler. Voici la commande la plus importante du chapitre :

{{step:ch26-appliquer}}

Le nom est interminable, mais lisez-le lentement : « récupère la base de secours, en continu, et rends-moi la main » (`DISCONNECT FROM SESSION`). Le processus `MRP0` est apparu, et son état résume tout : `WAIT_FOR_LOG`, il attend le journal suivant.

Donnons-lui en un. Un nouveau don arrive au Refuge :

{{step:ch26-don}}

`ENVOYE` et `APPLIQUE` portent le même numéro : la base de secours est à jour. Nous pouvons même le lire journal par journal, toujours depuis la primaire :

{{step:ch26-applique}}

Chaque journal récent apparaît **deux fois** : une ligne pour la destination 1, le fichier local, et une pour la destination 2, l'envoi à la base de secours. Seule la seconde peut être `APPLIED`.

Du côté de la base de secours, `V$DATAGUARD_STATS` mesure le retard :

{{step:ch26-retard}}

- `transport lag` : combien de temps de travail n'est **pas encore arrivé** ;
- `apply lag` : combien de temps de travail n'est **pas encore rejoué**.

Deux zéros. Si vous ne deviez surveiller qu'une seule chose, que ce soit ces deux lignes.

### Peut-on la lire ?

Vous avez une seconde base, à jour, et elle ne sert à rien en attendant le désastre. Le trésorier aimerait justement y lancer ses gros rapports :

{{step:ch26-ouvrir}}

Elle est occupée. Demandons d'abord au `MRP` de s'arrêter :

{{step:ch26-lecture}}

Le don de la pharmacie est là. Et la dernière commande a été refusée : `read-only access`. On peut lire une base de secours, on ne peut **jamais** y écrire.

::: question
Mais si j'ai arrêté l'application, elle prend du retard pendant que le trésorier travaille ?
:::

Exactement. On peut relancer l'application, base ouverte :

{{step:ch26-lire-et-suivre}}

`READ ONLY WITH APPLY` : on lit et on suit, en même temps.

::: warning
Cette possibilité s'appelle **Active Data Guard**, et c'est une option **payante** d'Oracle Enterprise Edition. La commande, elle, passe sans rien vous demander. Avant de l'utiliser dans une entreprise, vérifiez votre contrat.
:::

Au Refuge, nous resterons dans les clous. Remontons la base sans l'ouvrir, et relançons l'application :

{{step:ch26-refermer}}

### Bernard et la base de secours

Bernard a tout suivi, et il est enthousiaste :

— Alors on n'a plus besoin de sauvegardes ! On a deux bases !

Laissons-le faire. Cinq minutes plus tard, en « nettoyant » les adoptions terminées :

{{step:ch26-bernard}}

Allons chercher la table sur la base de secours :

{{step:ch26-bernard-secours}}

Zéro, là aussi. La base de secours a rejoué fidèlement **tout** ce qu'a fait la primaire, y compris la bêtise.

::: remember
Une base de secours protège d'une **panne**, pas d'une **erreur**. Le serveur brûle : elle vous sauve. Quelqu'un efface une table : elle l'efface aussi, au journal suivant. **Elle ne remplace pas les sauvegardes.**
:::

Heureusement, vous avez lu le chapitre 24 :

{{step:ch26-reparer}}

### Quand le lien se coupe

Un technicien vient changer l'onduleur de `srv-secours`. La base s'éteint :

{{step:ch26-coupure}}

Pendant ce temps, la vie continue au Refuge :

{{step:ch26-pendant}}

`ERROR`, et la colonne `ERROR` de la même vue donne le motif : `ORACLE not available`. Remarquez surtout ce qui **ne s'est pas** produit : la primaire n'a pas ralenti, et le don a été enregistré. C'est tout l'intérêt de `ASYNC`. En revanche, deux journaux manquent en face. Oracle appelle cela un **trou** (*gap*), et il le juge `RESOLVABLE`, puisque les journaux sont toujours sur le disque de `srv-ora`.

Le technicien a fini. Rallumons :

{{step:ch26-retour}}

La primaire réessaiera d'elle-même, à la fermeture d'un prochain journal, dès que cinq minutes auront passé depuis l'échec. Inutile d'attendre, on peut lui demander de le faire tout de suite :

{{step:ch26-rattrapage}}

Rattrapé. Vous n'avez copié aucun fichier : la primaire a comparé ce que la base de secours possédait à ce qu'elle aurait dû posséder, puis elle a envoyé la différence.

{{step:ch26-rattrapes}}

La colonne `CREATOR` en garde la trace. `LGWR` : envoyé en direct. `ARCH` : envoyé après coup, pour boucher le trou.

La base de secours tient elle aussi son journal de bord :

{{step:ch26-messages}}

La première vue, `V$ARCHIVE_GAP`, est vide : aucun trou. La seconde, `V$DATAGUARD_STATUS`, raconte l'histoire récente. `Media Recovery Waiting for…` est la phrase que vous voulez y voir en dernier.

::: error
Un trou ne se répare tout seul que si les journaux existent encore sur la primaire. S'ils ont été effacés entre-temps, il faudra les restaurer d'une sauvegarde, ou reconstruire la base de secours. D'où la section suivante.
:::

### RMAN et la base de secours

Notre script de nuit efface les journaux une fois sauvegardés. Si la base de secours était éteinte cette nuit-là ? Il effacerait des journaux qu'elle n'a pas encore reçus !

Au chapitre 8, nous avions donné une règle à RMAN : « ne supprime un journal que s'il est sauvegardé ». Ajoutons-lui une condition :

{{step:ch26-politique}}

Désormais, il faut **les deux** : appliqué sur la base de secours, et sauvegardé une fois. Mettons cette règle à l'épreuve. Suspendons l'application…

{{step:ch26-suspendre}}

… puis demandons à RMAN de tout sauvegarder et de tout effacer :

{{step:ch26-garde}}

`RMAN-08120` : le dernier journal est sauvegardé, mais pas encore rejoué en face. RMAN le garde. Tous les autres sont partis. Relançons l'application :

{{step:ch26-reprendre}}

Autre bonne nouvelle : puisque les deux bases sont identiques, on peut **sauvegarder depuis la base de secours**, et laisser la primaire tranquille. Sur `srv-secours` :

{{step:ch26-sauver}}

RMAN sait à qui il parle : `PHYSICAL STANDBY`. Une pièce sauvegardée ici peut être restaurée sur `srv-ora`, et réciproquement. Même DBID, mêmes fichiers.

::: info
Il y a une condition : `srv-ora` doit connaître l'existence de ces pièces. Or chaque base a son propre fichier de contrôle. C'est le cas où le **catalogue** du chapitre 23 devient indispensable, puisqu'il est commun aux deux. À défaut, `CATALOG START WITH '/sauvegardes/'` fait l'affaire.
:::

### Échanger les rôles

`srv-ora` a besoin de barrettes de mémoire. D'habitude, on prévient tout le monde et on ferme le Refuge pour l'après-midi. Cette fois, nous allons **échanger les rôles** : `srv-secours` devient primaire, `srv-ora` devient secours. C'est ce qu'on appelle un *switchover*. Il est prévu, réversible, et on n'y perd rien.

Demandons d'abord si tout est prêt :

{{step:ch26-verifier}}

`TO STANDBY` signifie « je peux devenir secours ». La vérification a réussi, avec un avertissement. Allons le lire :

{{step:ch26-alerte}}

Oracle nous recommande des **journaux de secours** (*standby redo logs*). Avec eux, la base de secours reçoit le travail au fil de l'eau, sans attendre la fermeture du journal. C'est un très bon conseil pour une vraie production, et cela ne nous empêche pas de basculer :

{{step:ch26-basculer}}

L'ancienne primaire a envoyé son tout dernier journal, puis elle s'est **éteinte**. L'erreur `ORA-01034` est donc attendue. En face :

{{step:ch26-nouvelle-primaire}}

Primaire, au centime près. À `srv-ora` maintenant : elle redémarre dans son nouveau rôle, et se met à suivre.

{{step:ch26-ancienne-primaire}}

Il reste une chose à faire, et on l'oublie toujours : la nouvelle primaire ne sait pas encore où expédier **ses** journaux.

{{step:ch26-sens-inverse}}

Le don du café des Halles est enregistré, et déjà recopié. Le Refuge n'a été fermé que le temps de quelques commandes. La mémoire est installée, et chacun reprend sa place. Sur `srv-secours` :

{{step:ch26-revenir}}

Sur `srv-ora` :

{{step:ch26-revenue}}

Et de nouveau sur `srv-secours` :

{{step:ch26-remettre}}

Le café des Halles a donné 25 € pendant que `srv-ora` était en travaux. Son don est bien là.

::: info
Rappelez-vous le `VALID_FOR=(…,PRIMARY_ROLE)`. Les deux bases ont maintenant une destination 2, qui pointe vers l'autre. Seule celle qui est primaire s'en sert, vous n'aurez donc plus jamais à y toucher.
:::

### Les vues de Data Guard

| Vue | À lire sur | La question à laquelle elle répond |
|---|---|---|
| `V$DATABASE` (`DATABASE_ROLE`, `SWITCHOVER_STATUS`) | les deux | Qui suis-je ? Puis-je basculer ? |
| `V$ARCHIVE_DEST_STATUS` | primaire | L'envoi fonctionne-t-il ? Où en est l'autre ? |
| `V$ARCHIVED_LOG` (`APPLIED`) | les deux | Ce journal-là a-t-il été rejoué ? |
| `V$DATAGUARD_STATS` | secours | Combien de retard ai-je ? |
| `V$MANAGED_STANDBY` | secours | Que font les processus `MRP` et `RFS` ? |
| `V$ARCHIVE_GAP` | secours | Me manque-t-il des journaux ? |
| `V$DATAGUARD_STATUS` | les deux | Que s'est-il passé récemment ? |

### Exercice : srv-ora ne répond plus

Il est 15 h. Le club de voile vient de donner 70 €, et une minute plus tard, `srv-ora` s'arrête net. Jouons la scène :

{{step:ch26-ex-don}}

{{step:ch26-ex-panne}}

On ne peut plus **échanger** les rôles, puisqu'une des deux bases ne répond plus. Il faut que `srv-secours` **prenne** le rôle. C'est un *failover*, et la commande est `ALTER DATABASE FAILOVER TO secours`.

1. Remettez le Refuge en service sur `srv-secours`.
2. Le don du club de voile est-il là ? Expliquez.
3. `srv-ora` redémarre une heure plus tard. Pourquoi faut-il surtout **ne pas** l'ouvrir ?
4. Faites-en une base de secours, sans la recopier. Indice : `V$DATABASE.STANDBY_BECAME_PRIMARY_SCN` et le chapitre 24.
5. Ramenez tout le monde à sa place.

#### Correction

**1. et 2.** Trois commandes, et le Refuge est ouvert :

{{step:ch26-ex-failover}}

3316 dons, exactement ce que nous avions **avant** le club de voile. Son don manque ! Il se trouvait dans le journal en cours, qui n'était pas encore fermé, donc pas encore envoyé. C'est le prix de `ASYNC` : on perd ce qui n'avait pas encore voyagé.

::: info
Si cette perte est inacceptable, il existe le transport `SYNC` : la primaire n'annonce `Commit complete` qu'une fois le travail reçu en face. On ne perd alors plus rien, mais chaque validation attend un aller-retour sur le réseau.
:::

Le *failover* n'est pas anodin, il a ouvert une nouvelle **incarnation** :

{{step:ch26-ex-incarnation}}

**3.** `srv-ora` revient à la vie :

{{step:ch26-ex-deux}}

Elle ne sait rien de ce qui s'est passé, et se croit toujours primaire. Si nous l'ouvrions, nous aurions **deux Refuges**, chacun recevant des dons que l'autre ignore. On appelle cela un *split-brain*, et personne ne sait recoller les morceaux.

**4.** Les deux bases ont la même histoire jusqu'à l'instant précis où `srv-secours` a pris le pouvoir. Cet instant est un SCN, et il est noté. Il suffit donc de **remonter le temps** jusque-là avec le Flashback, puis de changer de rôle :

{{step:ch26-ex-reintegrer}}

Aucun fichier recopié. Sans le Flashback, activé au chapitre 24, il aurait fallu refaire tout le `DUPLICATE`.

Profitons-en pour ressaisir le don perdu, grâce au reçu papier, et vérifions que les journaux circulent :

{{step:ch26-ex-suivre}}

**5.** Vous connaissez la danse :

{{step:ch26-ex-retour}}

{{step:ch26-ex-maison}}

{{step:ch26-ex-secours}}

J'ai glissé un `ALTER DATABASE FLASHBACK ON` sur la base de secours : la prochaine fois, c'est peut-être elle qui aura besoin de remonter le temps.

Et puisque l'histoire de la base a changé, la règle du chapitre 19 s'applique toujours :

{{step:ch26-ex-sauver}}

::: summary
- Une **base de secours** est la même base, même DBID, qui **rejoue en continu** les journaux de la **primaire**.
- On la fabrique avec **`DUPLICATE TARGET DATABASE FOR STANDBY`**. Les deux bases partagent `DB_NAME`, mais pas `DB_UNIQUE_NAME`.
- **`FORCE LOGGING`** est indispensable : ce qui n'est pas dans le journal n'arrive jamais en face.
- `LOG_ARCHIVE_DEST_2='SERVICE=…'` envoie les journaux, `RECOVER MANAGED STANDBY DATABASE DISCONNECT` les applique.
- Un journal manquant est renvoyé automatiquement, **s'il existe encore** : d'où la règle RMAN **`APPLIED ON ALL STANDBY`**.
- **Switchover** : échange prévu, sans perte. **Failover** : prise de pouvoir après une panne, avec une perte possible en `ASYNC`.
- L'ancienne primaire se réintègre par le **Flashback**, et ne doit **jamais** être ouverte telle quelle.
- Une base de secours protège des pannes, **pas des erreurs**. Gardez vos sauvegardes.
:::
