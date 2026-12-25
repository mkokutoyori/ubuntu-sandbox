## Sessions, verrous et blocages

Lundi, onze heures. Lucie, de la comptabilité, vous appelle : « L'application est plantée. J'ai cliqué sur *Enregistrer* et le sablier tourne depuis vingt minutes. » Vous vérifiez : la base répond parfaitement, le serveur se tourne les pouces, personne d'autre ne se plaint.

Rien n'est planté. Lucie fait la queue. Elle attend quelqu'un qui est parti déjeuner, et ni elle ni lui ne le savent.

Ce chapitre vous apprend à voir cette file d'attente invisible, à trouver qui la tient, et à décider quoi faire.

### Une session, c'est qui ?

Chaque personne, ou chaque programme, connectée à la base ouvre une **session**. C'est un peu la carte du client à l'hôtel : elle dit qui il est, d'où il vient, ce qu'il est en train de faire. Une session porte deux numéros, `SID` et `SERIAL#`. Le premier est réutilisé quand quelqu'un part ; le second change alors, pour éviter de confondre l'ancien et le nouveau.

Pour ce chapitre, il vous faut **trois terminaux** ouverts côte à côte sur `SRV-ORA` : un pour Karim, un pour Lucie, un pour vous. C'est important : chaque fenêtre est une session, et c'est leur rencontre qui nous intéresse. L'invite est la même dans les trois, alors regardez bien, avant chaque exemple, dans quelle fenêtre nous sommes.

D'abord, dans la vôtre, on donne à Lucie de quoi participer :

{{step:ch13-droits}}

### Deux personnes, une même ligne

**Fenêtre de Karim.** Un client de la chambre 201 prolonge son séjour. Karim modifie la réservation numéro 5, de quatre nuits à six :

{{step:ch13-karim}}

Il n'a pas tapé `COMMIT`. Le téléphone a sonné.

**Fenêtre de Lucie.** Elle regarde la même réservation :

{{step:ch13-lucie-lit}}

Quatre nuits. Lucie voit la dernière valeur **validée**, reconstruite grâce à l'annulation (c'était le chapitre 11). Remarquez surtout qu'elle l'a obtenue tout de suite.

::: remember
Dans Oracle, celui qui lit n'attend jamais celui qui écrit, et celui qui écrit n'attend jamais celui qui lit.
:::

Et si elle modifie une **autre** réservation ?

{{step:ch13-lucie-ailleurs}}

Aucun problème. Oracle ne ferme pas la table à clé, il ne verrouille que les lignes touchées. C'est un hôtel où chaque chambre a sa propre serrure : le ménage de la 201 n'empêche personne d'entrer dans la 102.

Maintenant, la même ligne que Karim :

{{step:ch13-lucie-bloquee}}

Et… rien. Pas d'erreur, pas de réponse, pas même l'invite `SQL>`. Voilà le sablier de Lucie. Deux personnes ne peuvent pas modifier la même ligne en même temps : Karim a posé un **verrou** (*lock*) dessus, et Lucie patiente jusqu'à ce qu'il se décide.

::: question
Combien de temps va-t-elle attendre ?
:::

Jusqu'à la fin de la transaction de Karim. S'il revient dans trois heures, trois heures. Oracle ne se lasse pas.

### Voir la file d'attente

**Votre fenêtre.** Une minute et demie a passé. La vue des sessions est `V$SESSION`, et elle a une centaine de colonnes ; en voici sept :

{{step:ch13-sessions}}

Lisons ligne par ligne :

- **Karim** est `INACTIVE`, et il attend `SQL*Net message from client` : en clair, la base attend qu'*il* tape quelque chose. C'est l'événement des gens partis déjeuner ;
- **Lucie** est `ACTIVE`, et bloquée. La colonne `BLOCKING_SESSION` désigne le coupable par son SID, et `EVENT` donne la raison : `enq: TX - row lock contention`, une dispute pour une ligne ;
- et `SYS`, c'est vous.

::: warning
Le piège classique est de chercher le problème chez la session `ACTIVE`, celle qui « travaille ». Ici, le responsable est la session endormie. Une session inactive **avec une transaction ouverte** est la chose la plus dangereuse de la salle.
:::

### Les verrous eux-mêmes

{{step:ch13-verrous}}

Deux types de verrous nous intéressent :

- `TX`, le verrou de **transaction**. `LMODE` 6 signifie « je le tiens, pour moi tout seul » ; `REQUEST` 6, « je le demande ». Celui de Karim a `BLOCK` à 1 : il en gêne un autre ;
- `TM`, le verrou de **table**, en mode 3. C'est un verrou poli : plusieurs sessions peuvent l'avoir ensemble. Il ne sert qu'à empêcher quelqu'un de supprimer ou de transformer la table pendant qu'on y travaille.

De quelle table parle-t-on, au fait ?

{{step:ch13-objets}}

### Le dénouement

**Fenêtre de Karim.** Il raccroche, et termine enfin :

{{step:ch13-karim-valide}}

**Fenêtre de Lucie.** À la même seconde, sans qu'elle ait touché à rien, sa commande aboutit :

{{step:ch13-lucie-liberee}}

Attention, pourtant : elle vient d'écrire « 5 nuits » par-dessus les « 6 nuits » de Karim, sans jamais avoir vu sa modification. Elle a bien fait d'annuler. Ce petit drame porte un nom, la **mise à jour perdue**, et on l'évite en réservant la ligne *avant* de réfléchir.

### Réserver une ligne : FOR UPDATE

**Fenêtre de Karim.** `FOR UPDATE` lit une ligne et pose le verrou en même temps. « Je la regarde, et personne n'y touche » :

{{step:ch13-karim-reserve}}

**Fenêtre de Lucie.** On peut aussi choisir comment réagir quand la place est prise :

{{step:ch13-lucie-nowait}}

Trois tempéraments :

- `NOWAIT` : « Occupé ? Tant pis, je reviendrai. » La réponse est immédiate, `ORA-00054` ;
- `WAIT 5` : « Je patiente cinq secondes, pas une de plus », puis `ORA-30006` ;
- `SKIP LOCKED` : « Donnez-moi ce qui est libre. » La réservation 5 manque dans la liste. C'est idéal quand plusieurs personnes se partagent une pile de travail.

Une application bien écrite utilise l'un des trois, et affiche « Karim modifie déjà cette réservation » au lieu d'un sablier.

::: info
Vous rencontrerez aussi `ORA-00054` en administrateur. Un `ALTER TABLE` ou un `DROP TABLE` a besoin de la table pour lui seul, et il n'attend pas : si quelqu'un y a une transaction ouverte, il échoue aussitôt.
:::

### L'étreinte mortelle

Karim modifie la réservation 1. Lucie, la 3. Jusque-là, tout va bien :

{{step:ch13-dead-karim}}

{{step:ch13-dead-lucie}}

Maintenant, Karim a besoin de la 3, que tient Lucie. Il attend.

{{step:ch13-dead-karim-attend}}

Et Lucie a besoin de la 1, que tient Karim. Elle attend aussi.

{{step:ch13-dead-lucie-attend}}

Chacun attend que l'autre s'en aille. C'est un **interblocage** (*deadlock*) : deux clients très polis devant une porte, « après vous », « je n'en ferai rien », jusqu'à la fin des temps. Oracle surveille ce genre de situation, et en quelques secondes il tranche. **Fenêtre de Karim** :

{{step:ch13-dead-verdict}}

`ORA-00060`. Lisez bien ce qui est annulé : **la dernière instruction seulement**. La modification de la réservation 1 est toujours là, avec son verrou, et Lucie attend encore. C'est à Karim, ou à son application, de faire `ROLLBACK`. Alors, et alors seulement :

{{step:ch13-dead-suite}}

::: info
Un interblocage n'est pas une panne de la base, c'est un défaut du programme. Le remède est presque toujours le même : que tout le monde prenne les lignes **dans le même ordre**, par exemple par numéro croissant.
:::

### Quand il faut trancher soi-même

Karim recommence. Il modifie la réservation 5, et cette fois il rentre chez lui.

{{step:ch13-oubli}}

{{step:ch13-oubli-lucie}}

Vingt minutes plus tard, Lucie vous appelle. **Votre fenêtre** : une jointure de `V$SESSION` avec elle-même, d'un côté celui qui attend, de l'autre celui qui bloque :

{{step:ch13-qui}}

Avant toute chose, on **téléphone**. « Karim, vous avez une modification en cours, je peux ? » Fermer une session, c'est annuler tout ce qu'elle n'a pas validé. Peut-être une ligne, peut-être une matinée de saisie.

Karim ne répond pas. La transaction dure depuis vingt minutes, la comptabilité est arrêtée : vous tranchez.

{{step:ch13-tuer}}

Il faut les deux numéros, `SID` et `SERIAL#`. Sans le second, vous risqueriez d'expulser le client suivant, arrivé entre-temps avec le même SID. Le mot `IMMEDIATE` demande de couper la connexion sans attendre.

**Fenêtre de Lucie** :

{{step:ch13-lucie-repart}}

Et quand Karim reviendra demain matin, sa fenêtre lui apprendra la nouvelle :

{{step:ch13-karim-revient}}

::: error
On ne supprime jamais une session sur la foi d'un simple SID griffonné il y a une heure. Relisez toujours `USERNAME`, `MACHINE` et `STATUS` juste avant. Et ne touchez jamais à une session dont la colonne `TYPE` vaut `BACKGROUND` : c'est un processus d'Oracle, et pour certains, l'instance entière s'arrête avec.
:::

### À vous de jouer

Vous en avez assez de réécrire cette jointure à chaque appel.

1. Avec le compte `hotel`, modifiez le prix de la chambre 101 sans valider. Vérifiez que Lucie peut toujours le lire.
2. Dans une autre fenêtre, toujours avec `hotel`, réservez la même chambre avec `FOR UPDATE`.
3. Écrivez une requête qui montre qui bloque qui, seulement si l'attente dépasse cinq minutes, et qui **rédige toute seule** l'ordre `ALTER SYSTEM KILL SESSION`.
4. Ne l'exécutez pas ! Libérez tout le monde proprement.

#### Correction

{{step:ch13-exo-odile}}

{{step:ch13-exo-lucie}}

{{step:ch13-exo-attente}}

Sept minutes plus tard :

{{step:ch13-exo-rapport}}

Pour écrire une apostrophe dans un texte SQL, on la double : c'est ce qui donne ces drôles de `'''`. Gardez cette requête sous la main, elle vous servira toute votre carrière.

Voyez aussi que les deux sessions portent le même nom : on peut parfaitement se bloquer soi-même, avec deux fenêtres ouvertes. C'est même très fréquent.

Et on termine sans violence :

{{step:ch13-exo-fin}}

{{step:ch13-exo-libre}}

### En résumé

- Une **session** se désigne par son `SID` et son `SERIAL#`.
- Les lecteurs et les écrivains ne se gênent pas. Deux écrivains sur la **même ligne**, si.
- Le verrou dure jusqu'au `COMMIT` ou au `ROLLBACK`. Des transactions courtes évitent presque tous les blocages.
- Le coupable est souvent `INACTIVE`. `BLOCKING_SESSION` le désigne.
- `FOR UPDATE` réserve une ligne ; `NOWAIT`, `WAIT n` et `SKIP LOCKED` évitent le sablier.
- `ORA-00060` annule une instruction, pas la transaction.
- `KILL SESSION` annule le travail en cours. On téléphone d'abord.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| qui est connecté, et ce qu'il attend | `V$SESSION` |
| les verrous tenus et demandés | `V$LOCK` |
| sur quelle table | `V$LOCKED_OBJECT` |
| qui attend qui, en une ligne | `DBA_WAITERS` |
