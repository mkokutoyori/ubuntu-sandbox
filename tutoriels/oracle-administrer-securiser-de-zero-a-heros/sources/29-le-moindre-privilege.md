## Le moindre privilège

« Donner exactement ce qu'il faut, et rien de plus. » On appelle cela le **principe du moindre privilège**. Tout le monde l'approuve, et presque personne ne l'applique, pour une raison simple : comment savoir ce qu'*il faut* ?

Pour Karim, il suffisait de lui demander. Mais pour l'application de réservation, écrite il y a cinq ans par un prestataire disparu ? On n'ose rien retirer, de peur de tout casser. Alors on ne retire rien.

Il existe une bien meilleure méthode : **observer**.

### Espionner les droits utilisés

Le paquet `DBMS_PRIVILEGE_CAPTURE` note tous les privilèges dont quelqu'un se sert réellement. Demandons-lui de suivre le compte `HOTEL` :

{{step:ch29-capture}}

La condition s'écrit comme un petit filtre : « quand l'utilisateur de la session est `HOTEL` ». Laissons maintenant l'application travailler :

{{step:ch29-journee}}

Dans la vraie vie, on attend. Une semaine au moins, et jusqu'à la clôture du mois s'il existe des traitements mensuels. Puis on arrête la capture, et on demande le rapport :

{{step:ch29-resultat}}

L'application a besoin d'**un** seul privilège système : se connecter. Elle en a dix autres dont elle ne s'est jamais servie. La colonne `PATH` montre le chemin par lequel chacun est arrivé : `GRANT_PATH('HOTEL', 'RESOURCE')` se lit « `HOTEL` l'a reçu par le rôle `RESOURCE` ».

::: warning
« Pas utilisé pendant la capture » ne veut pas dire « inutile ». Si le bilan annuel se fait en janvier, une capture d'octobre ne le verra pas. Retirez, mais gardez sous la main l'ordre `GRANT` qui répare.
:::

### Un compte pour l'application

Il y a plus grave que ces dix privilèges. L'application se connecte avec le compte `HOTEL`, qui est le **propriétaire** des tables. Or un propriétaire n'a besoin d'aucune permission pour vider, modifier ou supprimer ce qui lui appartient. Aucun `REVOKE` n'y peut rien !

C'est l'erreur la plus répandue de toutes. La règle : **le compte qui possède les tables n'est jamais celui qui s'en sert.** Créons un compte pour le programme des arrivées, qui ne fait que lire :

{{step:ch29-compte-appli}}

Les deux **synonymes** évitent de réécrire le programme : quand il demande `reservations`, Oracle comprend `hotel.reservations`. Il ne reste qu'à changer le nom et le mot de passe dans le script :

{{step:ch29-bascule}}

Même résultat à l'écran, risque cent fois plus petit. Celui qui volerait ce mot de passe pourrait lire deux tables, et c'est tout.

Nous en avons profité pour fermer le fichier : `chmod 700` signifie que seul `root` peut le lire. Un mot de passe écrit en clair dans un fichier lisible par tous n'est plus un mot de passe. Nous ferons encore mieux avec un portefeuille (*wallet*) dans la partie 6.

### Donner un geste, pas une table

Lucie marque les factures comme payées. Pour cela, elle a `UPDATE` sur `FACTURES`. Mais ce droit lui permet aussi de changer les montants… Ce qu'il faut lui donner, ce n'est pas le droit de *modifier la table*, c'est celui d'*encaisser une facture*. En PL/SQL, cela s'écrit :

{{step:ch29-procedure}}

Lucie n'a plus le droit de modifier la table, mais elle peut exécuter la procédure :

{{step:ch29-encaisser}}

Comment une procédure peut-elle réussir là où Lucie échoue ? Parce qu'elle s'exécute avec les droits de son **propriétaire**, `HOTEL`. C'est le guichet de la banque : vous ne pouvez pas entrer dans le coffre, mais le guichetier y va pour vous, et seulement pour les opérations prévues. Remarquez qu'il refuse même d'encaisser deux fois.

::: remember
Une procédure est le moyen le plus fin de donner un droit : on n'autorise plus un verbe sur une table, mais une action de votre métier, avec ses contrôles.
:::

### L'autre sorte de procédure

Le guichetier a un défaut : il a toutes les clés de la banque. Si l'on peut lui faire faire autre chose que prévu, c'est un désastre. Pour un outil général, on préfère une procédure qui travaille avec les droits de **celui qui l'appelle** :

{{step:ch29-appelant}}

`AUTHID CURRENT_USER` change tout. Lucie compte les factures, car elle a le droit de les lire. Elle ne compte pas les employés, car elle n'a aucun droit sur eux, et la procédure ne lui en prête pas.

| | Droits du propriétaire | Droits de l'appelant |
|---|---|---|
| S'écrit | par défaut (`AUTHID DEFINER`) | `AUTHID CURRENT_USER` |
| Travaille avec les droits | de son propriétaire | de celui qui l'appelle |
| Sert à | offrir une action précise | partager un outil |

Et `DBMS_ASSERT`, au milieu ? Il vérifie que le nom reçu est bien un nom de table, et pas un morceau de SQL malveillant. C'est notre premier contact avec l'**injection**, à laquelle le chapitre 35 est consacré.

### En résumé

- Pour savoir ce dont quelqu'un a besoin, on observe : `DBMS_PRIVILEGE_CAPTURE`.
- Le propriétaire des tables et le compte de l'application sont **deux** comptes.
- Un synonyme évite de réécrire les programmes.
- Une procédure donne une action, au lieu d'un droit sur une table.
- `AUTHID CURRENT_USER` : la procédure ne prête aucun droit.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| les captures existantes | `DBA_PRIV_CAPTURES` |
| les privilèges utilisés | `DBA_USED_PRIVS`, `DBA_USED_SYSPRIVS`, `DBA_USED_OBJPRIVS` |
| les privilèges inutiles | `DBA_UNUSED_PRIVS`, `DBA_UNUSED_SYSPRIVS_PATH` |
| si une procédure est « propriétaire » ou « appelant » | colonne `AUTHID` de `DBA_PROCEDURES` |
| les synonymes | `DBA_SYNONYMS` |
