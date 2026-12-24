## TP final : la nuit où quelqu'un a lu les cartes

Il est 3 h 12. Votre téléphone vibre sur la table de nuit. C'est Odile, et elle ne dit même pas bonjour :

« L'alarme de la base a sonné. Des centaines de fois. Karim vient de m'appeler. Dites-moi que c'est une panne. »

Ce n'est pas une panne.

Dans un bon vieil épisode de *Columbo*, on voit le crime d'abord, et l'enquête ensuite. Nous allons faire pareil : vous jouerez le voleur pendant une minute, puis vous passerez le reste du chapitre à le démasquer. Le plaisir n'est pas de deviner *qui*, mais de **prouver** *comment*.

### Le crime

Quelqu'un est assis devant `PC-ADMIN`. Il connaît un vieux mot de passe de Lucie, celui d'il y a deux ans : `Renne-Rouge-24`. Il se dit qu'une comptable pressée n'a sûrement changé que la fin…

Ouvrez `PC-ADMIN`, et tapez ce qu'il a tapé :

{{step:ch45-vol}}

Prenez le temps de lire, c'est instructif. La boucle du bas essaie 24, puis 25, puis 26. Deux refus, et la porte s'ouvre.

Et pourtant, Lucie ne voit pas les cartes ! Depuis le chapitre 33, un masque les recouvre. Alors le voleur ne demande pas à *voir* la carte. Il joue aux devinettes : « La carte de Mme Dupin commence-t-elle par 0 ? par 1 ? par 2 ? » La base ne montre rien, mais elle répond honnêtement **oui** ou **non**. Dix-neuf caractères plus tard, il a tout.

Pour finir, il coche la facture 4 comme payée. Un petit cadeau à quelqu'un, sans doute.

::: error
**Le masque cache la valeur affichée, pas la valeur comparée.** Le chapitre 33 vous avait prévenu. Voilà ce que cela donne pour de vrai.
:::

### Le sujet

Oubliez ce que vous venez de taper. Il est 3 h 15, vous êtes en pyjama, et vous ne savez rien. (Vos écrans, eux, afficheront l'heure de votre machine, et ce livre celle de la nôtre : le voleur est passé à 8 h 05. Jouez le jeu, lisez « 3 h ».) Odile a besoin de réponses, dans cet ordre :

1. Que faut-il sauver **avant** de toucher à quoi que ce soit ?
2. Quel compte, depuis quelle machine, à quelle heure ?
3. Qu'est-ce qui a été lu ? Quels clients faut-il prévenir ?
4. Quelque chose a-t-il été modifié ?
5. Peut-on croire la piste d'audit ?
6. Arrêtez l'hémorragie.
7. Trouvez la vraie cause, réparez, et prouvez que le même script ne marche plus.

Tout ce qu'il vous faut se trouve dans les parties 5 à 7. Un indice pour la troisième question : la piste ne garde pas seulement le texte des requêtes. Allez, à vous !

### Correction

#### 1. Geler la scène

Le premier réflexe est de verrouiller, couper, redémarrer. Mauvaise idée ! Un policier qui entre dans la pièce ne commence pas par passer l'aspirateur.

On copie d'abord les preuves, et on prend leurs empreintes :

{{step:ch45-geler}}

`SET MARKUP CSV ON` demande à SQL\*Plus de sortir du CSV, un format que n'importe quel tableur sait ouvrir. L'avocat de l'hôtel vous remerciera.

::: question
**À quoi sert `sha256sum` ?**

À calculer une empreinte du fichier. Changez une seule lettre, et l'empreinte devient méconnaissable. Notez ces deux lignes sur un papier, faites-les signer par Odile, et personne ne pourra prétendre plus tard que vous avez arrangé les preuves.
:::

#### 2. Qui, d'où, quand ?

Commençons par les portes. Qui s'est présenté depuis un poste inhabituel ?

{{step:ch45-qui}}

Deux codes `1017`, mauvais mot de passe, à la suite. Les connexions réussies ne sont pas dans cette liste, car notre politique du chapitre 41 ne note que les échecs. Mais la suite de la piste parle pour elles. Et le journal du listener, lui, note tous ceux qui frappent :

{{step:ch45-porte}}

Trois visites : deux refusées, puis une troisième. L'adresse est `192.168.60.100`, la machine s'appelle `pc-admin`.

Relisez ce nom. `PC-ADMIN`. C'est **votre** ordinateur.

::: question
**Mais je dormais !**

Je vous crois. La base aussi, d'ailleurs : elle n'accuse personne. Elle dit « le compte de Lucie, depuis le poste `pc-admin`, sous l'utilisateur `user` ». Un compte, une machine, une heure. **Jamais un visage.** Le visage, il faut le chercher ailleurs : badge, caméra, registre. Nous y reviendrons.
:::

#### 3. Qu'est-ce qui a été lu ?

Rassemblons les requêtes de cette visite par texte :

{{step:ch45-lu}}

La même question, posée 231 fois. Aucune comptable au monde ne travaille comme cela.

Le texte contient `:B1`, `:B2`, `:B3`. Vous les reconnaissez ? Ce sont des variables. Oracle transforme ainsi les requêtes écrites dans un bloc PL/SQL, et range les valeurs à part, dans `SQL_BINDS`. C'est là que se cache toute l'histoire :

{{step:ch45-valeurs}}

À lire de bas en haut, puisque nous avons demandé la fin d'abord. `#1` est le nom, `#2` ce que le voleur connaît déjà, `#3` le numéro du caractère qu'il essaie. On le voit reconstituer la carte **chiffre par chiffre**. C'est presque un film.

Il nous faut maintenant la liste des victimes. Le texte entre `:` et `#2` est le nom ; le nombre entre parenthèses, la longueur de ce qui est déjà deviné :

{{step:ch45-victimes}}

Une carte fait dix-neuf caractères, tirets compris. Il en connaissait dix-huit au dernier essai, et le dernier essai fut le bon. Deux clients, deux cartes **entières** : Anne Dupin et Paul Roche. Les autres n'ont pas été touchés.

::: remember
Mesurez la valeur de cette réponse. Sans la piste, il aurait fallu écrire à *tous* les clients de l'hôtel. Avec elle, on écrit à deux personnes, et on sait quoi leur dire.
:::

::: warning
La piste contient donc, elle aussi, des morceaux de cartes ! Votre `piste.csv` est aussi sensible que la table des clients. Il ne part pas en pièce jointe d'un courriel.
:::

#### 4. Qu'est-ce qui a été modifié ?

La politique ne surveillait que les lectures. Heureusement, Oracle garde un moment les anciennes versions des lignes. `VERSIONS BETWEEN` les fait défiler :

{{step:ch45-modifie}}

`N`, puis un `U` comme `UPDATE`, puis `O`. L'heure est celle de la visite. La facture 4 n'a jamais été payée.

::: info
Ces versions viennent de l'espace `UNDO` du chapitre 11, et elles s'effacent avec le temps. Voilà une question à poser dans la première heure, pas la semaine suivante.
:::

#### 5. Peut-on croire la piste ?

Un voleur qui serait passé `SYSDBA` aurait pu faire le ménage. Comptons les lectures du compte de Lucie dans la base :

{{step:ch45-compte-base}}

Puis dans le double, sur `SRV-COFFRE`, une machine que le voleur n'a pas pu atteindre :

{{step:ch45-compte-coffre}}

Le même nombre des deux côtés. Personne n'a effacé de ligne. Le chapitre 43 vient de se rembourser en une commande.

#### 6. Arrêter l'hémorragie

Les preuves sont à l'abri. *Maintenant*, on ferme :

{{step:ch45-stop}}

Verrouiller un compte n'expulse pas une session déjà ouverte. C'est pourquoi on regarde aussitôt `V$SESSION`. S'il restait une ligne, on la couperait avec `ALTER SYSTEM KILL SESSION 'sid,serial#' IMMEDIATE`. Ici, il est parti.

#### 7. La vraie cause

« Le mot de passe était mauvais. » C'est vrai, mais c'est la réponse facile. Demandez-vous plutôt : pourquoi le mot de passe d'une comptable suffit-il à ouvrir les cartes bancaires ?

{{step:ch45-cause}}

Trois bénéficiaires. L'application encaisse, elle a besoin de la carte. Mais la comptabilité ? Elle suit des factures. Et la réception ? Quand Karim a besoin d'une carte, le client la lui tend.

Nous avions posé un masque sur une donnée dont ces gens **n'avaient pas besoin**. Le meilleur masque, c'est l'absence :

{{step:ch45-repare}}

Plus de colonne `CARTE`, donc plus rien à deviner. Rendons son compte à Lucie, avec une phrase de passe qu'elle retiendra et qui ne se termine pas par une année :

{{step:ch45-lucie}}

Passons au test qui compte. Imaginons le pire : le voleur apprend même cette nouvelle phrase. Il relance son script :

{{step:ch45-rejoue}}

`ORA-00942`. Il a la clé, et la pièce a disparu. Lucie, elle, travaille normalement :

{{step:ch45-travail}}

Reste la facture 4, que l'on remet comme avant, après accord de Lucie :

{{step:ch45-facture}}

::: remember
**Un mot de passe volé, cela arrivera encore.** On ne construit pas une défense sur l'espoir que non. On fait en sorte que chaque compte, une fois volé, vaille le moins possible.
:::

### Et l'alarme ?

Elle a parfaitement marché. Elle a sonné plus de deux cents fois :

{{step:ch45-alarme}}

Le problème est qu'elle a sonné… dans une table. C'est Karim, qui jetait un œil à l'écran par ennui, qui a prévenu Odile. Une alarme que personne n'entend est une décoration.

Vous savez déjà réparer cela : cette requête, planifiée toutes les cinq minutes avec le chapitre 15, et un message à la personne d'astreinte dès qu'elle rend une ligne. Remarquez le `HAVING COUNT(*) > 20` : on ne réveille personne pour une carte regardée, on réveille quelqu'un pour vingt.

### Le compte rendu

Comme au chapitre 36, une page suffit. Cette fois, regardez la différence :

- **Que s'est-il passé ?** Le compte de Lucie a été utilisé depuis `PC-ADMIN`, après deux essais de mot de passe ratés. Un script a reconstitué deux numéros de carte et marqué une facture comme payée.
- **Qui est touché ?** Anne Dupin et Paul Roche. Personne d'autre. La piste le montre, et son double le confirme.
- **Qu'avons-nous fait ?** Preuves copiées et scellées, compte coupé, accès aux cartes retiré, facture rétablie, attaque rejouée sans succès.
- **Que reste-t-il à faire ?** La banque doit bloquer deux cartes ce matin. Les deux clients doivent être appelés, par une vraie voix. Et la direction doit prévenir l'autorité de protection des données : les 72 heures courent depuis cette nuit.

Au chapitre 36, nous avions dû écrire : « nous ne savons pas qui a lu quoi ». Cette phrase a disparu. C'est tout ce que la partie 7 vous a apporté, et c'est énorme.

### Encore une petite chose…

Columbo s'arrête toujours sur le pas de la porte.

Vous descendez à la réception, et vous demandez à Karim le registre de nuit. À 3 h 02, une ligne : « Tom, l'ancien stagiaire. Venu chercher son parapluie. »

« Il pleuvait ? », demandez-vous.

Karim réfléchit. « Non. »

Votre bureau était ouvert. Votre poste aussi : la veille, vous étiez parti sans verrouiller l'écran. Quarante-quatre chapitres de chiffrement, de rôles et de politiques d'audit, et il a suffi d'une chaise vide.

Que Tom soit coupable, c'est à la police de le dire, pas à vous ni à la base. Mais dès ce soir, prenez une habitude qui ne coûte rien : `Windows + L` ou `Ctrl + Alt + L`. Puis levez-vous.

### Pour aller plus loin

- La politique ne note que les connexions ratées. Ajoutez-lui les réussies pour les comptes du personnel. Quel volume cela représente-t-il en une journée ?
- Écrivez la requête qui aurait trouvé ce voleur : deux échecs `1017`, puis des lectures du même compte dans la minute.
- Lucie n'a aucune raison de se connecter depuis `PC-ADMIN`. Avec le déclencheur de connexion du chapitre 32, limitez chaque compte à sa machine.
- La vue `HOTEL.CLIENTS_RECEPTION` a perdu sa carte. Un écran de la réception l'affichait-il ? Prévenez Karim *avant* qu'il ne vous appelle.

### En résumé

| Vous cherchez… | Regardez… |
|----------------|-----------|
| les tentatives ratées | `UNIFIED_AUDIT_TRAIL`, `RETURN_CODE = 1017` |
| tous ceux qui ont frappé | `listener.log` |
| ce qui a été demandé, et avec quelles valeurs | `SQL_TEXT` et `SQL_BINDS` |
| ce qu'une ligne valait avant | `VERSIONS BETWEEN SCN MINVALUE AND MAXVALUE` |
| si la piste est intacte | son double, sur une autre machine |
| qui est encore là | `V$SESSION` |
| qui peut lire une colonne | `DBA_TAB_PRIVS` croisée avec `DBA_TAB_COLUMNS` |

### Vous voilà administrateur

Au premier chapitre, vous demandiez ce qu'était une instance. Cette nuit, vous avez mené une enquête en pyjama, sans rien casser, et vous avez donné à votre directrice des réponses plutôt que des excuses.

Vous n'avez pas retenu toutes les commandes, et ce n'est pas grave : personne ne les retient. Retenez les réflexes. Donner le moins possible. Suivre la donnée, pas la table. Noter ce qui se passe, et ranger la note ailleurs. Essayer avant de croire. Et sauvegarder, toujours.

L'Hôtel des Trois Sapins est entre de bonnes mains. Odile vous attend en bas avec un chocolat chaud. Bravo, et bonne nuit !
