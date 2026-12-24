## L'audit fin

Le bijoutier de la grande rue a deux alarmes. Celle de la porte sonne dès qu'on entre. Avec trente clients par jour, plus personne ne l'écoute. Celle de la vitrine aux diamants, elle, est muette toute l'année. Le jour où elle sonne, tout le monde court.

La politique du chapitre précédent est une alarme de porte : elle réagit à *toute* lecture de la table des clients. Or ce qui nous inquiète, c'est une seule colonne, `CARTE`. Il nous faut l'alarme de la vitrine.

Elle s'appelle l'**audit fin** (en anglais *fine-grained auditing*, ou FGA), et se règle avec le paquet `DBMS_FGA`.

### Surveiller une colonne

{{step:ch42-politique}}

Une table, un nom de politique, une colonne. Pas besoin de l'activer : elle l'est dès sa création. Testons avec quatre requêtes, deux innocentes et deux qui touchent à la carte. Saurez-vous dire lesquelles ?

{{step:ch42-lectures}}

{{step:ch42-piste}}

Deux lignes seulement.

- Karim, quand il demande un courriel : rien. Quand il demande la carte : noté. Il n'a pourtant vu que des étoiles, grâce au chapitre 33. La demande suffit.
- Lucie, quand elle compte les clients : rien. Mais sa seconde requête est notée, alors que la carte n'est **pas affichée** : elle sert dans le `WHERE`. Et c'est très bien ainsi. En essayant `LIKE '4970-1%'`, puis `LIKE '4970-10%'`, on devine un numéro chiffre par chiffre sans jamais l'afficher !

::: info
Notez l'adresse : `DBA_FGA_AUDIT_TRAIL`. En mode mixte, l'audit fin a sa propre vue. Dans une base passée en mode *pur*, ces lignes rejoindraient `UNIFIED_AUDIT_TRAIL`.
:::

### Le piège de la piste trop bavarde

Voici comment travaille une vraie application : elle ne colle pas la valeur dans la requête, elle la passe à côté, dans une **variable liée**.

{{step:ch42-valeur}}

Le texte de la requête ne contient que `:c`. On pourrait croire que le numéro échappe à la piste…

{{step:ch42-valeur-piste}}

La colonne `SQL_BIND` se lit ainsi : variable n° 1, longueur 19, puis la valeur. C'est précieux pour une enquête : on sait *quel* client a été cherché. Et c'est ennuyeux, car notre piste contient maintenant un numéro de carte entier, en clair, dans une table que nous n'avions pas prévu de protéger.

À vous de choisir. Le paramètre `audit_trail` propose :

- `DBMS_FGA.DB + DBMS_FGA.EXTENDED` : avec le texte et les valeurs. C'est le réglage par défaut ;
- `DBMS_FGA.DB` : qui, quand, quelle politique, mais ni texte ni valeurs.

Pour des numéros de carte, le second est plus sage.

### Faire sonner l'alarme

Une trace que l'on lit le vendredi, c'est bien. Être prévenu tout de suite, c'est mieux. L'audit fin sait appeler une procédure de votre choix, le **gestionnaire** (*handler*). Écrivons-en une toute simple, qui remplit un registre :

{{step:ch42-alarme}}

Trois paramètres, toujours les mêmes, qu'Oracle remplira : le propriétaire, l'objet, la politique. Quant à `PRAGMA AUTONOMOUS_TRANSACTION`, il permet à la procédure de valider son propre travail sans valider celui de l'utilisateur. Sans lui, un `ROLLBACK` du voleur effacerait aussi l'alerte !

Dans la vraie vie, vous enverriez plutôt un courriel ou un message à l'astreinte. L'idée est la même.

On ne modifie pas une politique fine : on la supprime, puis on la recrée.

{{step:ch42-brancher}}

Au passage, nous avons ajouté une **condition** : l'application, qui consulte cette table toute la journée, ne fera pas sonner. (Rassurez-vous, `APPLI_AILLEURS` la surveille toujours si elle se promène.)

{{step:ch42-sonnerie}}

L'application est passée en silence. Lucie a fait sonner.

### Une alarme en panne ferme la boutique

Que se passe-t-il si la procédure elle-même échoue ? Cassons son registre, pour voir :

{{step:ch42-en-panne}}

::: error
**ORA-28144: Failed to execute fine-grained audit handler.** La lecture de la carte est **refusée**, parce que l'alarme n'a pas pu sonner. La seconde requête, elle, ne touche pas à la carte, et passe sans encombre.
:::

C'est logique : mieux vaut fermer la vitrine que la laisser sans surveillance. Mais imaginez la scène avec un gestionnaire qui envoie un courriel, le jour où le serveur de messagerie est arrêté. Plus personne ne peut payer. Et l'erreur, vue du guichet, est incompréhensible.

D'où trois conseils : un gestionnaire doit être **court**, il doit **attraper ses propres erreurs** (`EXCEPTION WHEN OTHERS`) si l'activité passe avant l'alarme, et il ne doit jamais **attendre** un autre serveur. Il écrit dans une table, et un job du chapitre 19 se charge d'envoyer les courriels.

Réparons :

{{step:ch42-reparer}}

### Laquelle choisir ?

| | Audit unifié | Audit fin |
|---|---|---|
| Surveille | des actions, des droits, des objets | des lignes et des colonnes précises |
| Voit `SYS` | oui | **non** |
| Peut agir | non, il note | oui, il appelle votre procédure |
| Risque | trop de lignes | un gestionnaire en panne |
| Pour quoi | l'ordinaire, partout | un ou deux trésors |

La ligne « Voit `SYS` » a son importance : l'audit fin ignore l'administrateur. Voilà pourquoi la politique `GESTES_SYS` du chapitre 41 reste indispensable. L'un ne remplace pas l'autre.

### À vous de jouer

Un bruit court à l'hôtel : quelqu'un baisserait le prix d'une chambre, réserverait pour un ami, puis remettrait le prix d'origine. Écrivez une politique qui note les **modifications** de `PRIX_NUIT` dans `HOTEL.CHAMBRES`, mais pas les lectures. Indice : le paramètre `statement_types` vaut `SELECT` si l'on ne dit rien.

::: question
**Correction**

{{step:ch42-prix}}

Pour l'essai, prêtons deux droits à Lucie, le temps d'une fausse manœuvre :

{{step:ch42-prix-essai}}

Vérifions, et profitons-en pour lister nos politiques :

{{step:ch42-prix-piste}}

Remarquez que la modification a été annulée par `ROLLBACK`, et que la trace est toujours là. Le bruit qui court va s'arrêter tout seul.
:::

::: remember
**L'audit fin se garde pour les trésors.** Une colonne, une condition, une alarme courte. Et n'oubliez pas que la piste peut contenir elle-même ce que vous cherchez à protéger.
:::

### En résumé

| Vous cherchez… | Regardez… |
|----------------|-----------|
| les politiques fines et ce qu'elles visent | `DBA_AUDIT_POLICIES` |
| leurs colonnes, une par ligne | `DBA_AUDIT_POLICY_COLUMNS` |
| ce qu'elles ont noté | `DBA_FGA_AUDIT_TRAIL` |
| les valeurs passées à la requête | colonne `SQL_BIND` de la piste |

Nos caméras tournent, et les bandes s'accumulent. Où sont-elles rangées ? Pour combien de temps ? Et si l'intrus emporte le magnétoscope ? C'est le sujet du chapitre 43.
