## TP : le grand ménage

Le directeur financier vous écrit : « L'assurance nous demande qui a accès à quoi. Pouvez-vous me répondre avant midi ? » Il y a une semaine, cette question vous aurait donné des sueurs froides. Aujourd'hui, il ne reste que quelques poussières.

### Le sujet

À vous de jouer. Il reste cinq choses à faire :

1. Tom est verrouillé depuis assez longtemps. Vérifiez qu'il ne possède rien, puis supprimez-le.
2. Plus personne ne doit pouvoir se connecter avec le compte `HOTEL`, et il ne doit plus avoir de privilège inutile. L'application doit continuer de marcher.
3. Changez les derniers mauvais mots de passe : celui d'Odile, et celui de `SYSTEM`, qui est encore celui d'usine.
4. Produisez les deux listes demandées par l'assurance : les comptes, et les privilèges de chacun.
5. Reprenez l'ordinateur du visiteur, et refaites l'attaque du chapitre 23.

Prenez votre temps, essayez vraiment, et ne regardez la suite qu'après.

### Correction

**Tom.** On vérifie d'abord ce qu'il possède, y compris ses tâches planifiées, que l'on oublie toujours :

{{step:ch30-tom}}

Rien : le `DROP USER` passe sans `CASCADE`. C'est d'ailleurs une bonne sécurité de l'écrire **sans** `CASCADE` : si nous nous étions trompés, Oracle aurait refusé.

**HOTEL et les mots de passe.** Le propriétaire des tables n'a plus besoin d'entrer, puisque l'application a son propre compte :

{{step:ch30-hotel}}

Et ses tables ? Elles ne bougent pas. Posséder ne demande aucun privilège système.

**La liste des comptes :**

{{step:ch30-controle-comptes}}

Chaque ligne a un visage ou une fonction. C'est cela, une base bien tenue : pas une base sans comptes, mais une base où l'on sait répondre à « et celui-là, c'est qui ? ».

**La liste des privilèges :**

{{step:ch30-controle-droits}}

La première liste ne contient que `CREATE SESSION`. Comparez avec celle du chapitre 23 ! Et le rôle `DBA` n'appartient plus qu'aux deux comptes d'Oracle.

**Le visiteur.** Le moment de vérité :

{{step:ch30-visiteur}}

Sept essais, sept portes closes. Et l'hôtel, lui, continue de tourner :

{{step:ch30-application}}

### Pour aller plus loin

- `C_SAUVEGARDE` et `C_ASTREINTE` sont encore dans le profil `DEFAULT`. Lequel leur conviendrait ?
- Écrivez un script `revue.sql` avec les deux requêtes de contrôle. Lancez-le tous les mois et comparez avec le mois précédent. Une ligne nouvelle est une question à poser.
- Un saisonnier arrive en février. Combien d'instructions vous faut-il pour l'accueillir ? Et pour son départ ?

::: remember
Le ménage des droits n'est pas un grand soir, c'est une habitude. Les droits s'accumulent d'eux-mêmes, un par un, toujours pour une bonne raison.
:::

Le lab `labs/04-comptes-en-ordre.json` contient la base dans l'état où nous la laissons. Les portes sont bien gardées. Mais que se passe-t-il si quelqu'un, qui a le droit d'entrer, regarde ce qu'il ne devrait pas voir ? Karim voit toujours les numéros de carte… C'est le sujet de la partie suivante.
