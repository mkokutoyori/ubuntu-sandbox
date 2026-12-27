## La corde de rappel : sauvegarder et revenir en arrière

Il y a deux sortes d'administrateurs réseau : ceux qui se sont déjà coupés de l'équipement qu'ils configuraient à distance, et ceux à qui cela va arriver.

Ce chapitre s'adresse aux deux.

### Garder des copies, sans y penser

`write memory` n'enregistre qu'**une** version, et écrase la précédente. Demandons au routeur de garder une copie à chaque fois :

{{step:ch24-archive}}

{{step:ch24-premiere}}

`write-memory`, avec un trait d'union, veut dire « à chaque enregistrement » ; `maximum 5` garde les cinq dernières.

### Qu'est-ce qui a changé ?

Imaginons que Basile soit repassé. (Il jure que non.)

{{step:ch24-basile}}

Plus rien ne va, et tout a l'air normal. Au lieu de relire deux cents lignes, on demande la **différence** :

{{step:ch24-differences}}

`-` ce qui a disparu, `+` ce qui est apparu. C'est une des commandes les plus utiles de ce livre : la question « qu'est-ce qui a changé ? » résout la moitié des pannes.

Et pour revenir en arrière :

{{step:ch24-remplacer}}

{{step:ch24-remplace}}

La description, le coût, la fausse route : tout est rentré dans l'ordre, sans redémarrer.

::: warning
`configure replace` **remplace**. À ne pas confondre avec `copy flash:orvalle-1 running-config`, qui **ajoute** : ce qui a été écrit en trop resterait en place. C'est l'une des confusions les plus coûteuses du métier.
:::

### Une copie hors de la maison

Une sauvegarde rangée dans l'appareil brûle avec lui. On l'emporte, par SSH :

{{step:ch24-scp}}

{{step:ch24-copie}}

{{step:ch24-copie-lue}}

::: remember
Une sauvegarde de configuration contient des secrets, des adresses et le plan du réseau : c'est un document **confidentiel**. On la range où peu de gens vont, et on vérifie de temps en temps qu'elle se relit. Une sauvegarde jamais relue n'est qu'un espoir.
:::

### Travailler sans filet, avec une corde

Vous devez modifier l'interface par laquelle vous êtes connecté. Si vous vous trompez, vous coupez la branche où vous êtes assis. La parade est vieille comme IOS :

{{step:ch24-minuteur}}

« Si je ne dis rien d'ici cinq minutes, redémarre. » Et comme je n'ai **rien enregistré**, il redémarrera dans l'état d'avant. Maintenant, l'erreur :

{{step:ch24-scie}}

{{step:ch24-coupe}}

Plus personne. À trente kilomètres de là, vous seriez en train de chercher vos clés de voiture. Au lieu de cela, vous allez vous faire un café.

{{step:ch24-attendre}}

{{step:ch24-reparti}}

`returned to ROM by reload` : le routeur s'est relevé tout seul, et l'interface est ouverte. Votre SSH fonctionne :

{{step:ch24-cles}}

::: question
A-t-on perdu quelque chose ?
:::

Oui : tout ce qui n'était pas enregistré. Par exemple, l'autorisation de copie par SSH que nous venions de donner. On la remet, et cette fois on enregistre :

{{step:ch24-oublie}}

::: remember
La corde de rappel, dans l'ordre : `write memory`, `reload in 10`, la modification risquée, une vérification, puis `reload cancel`, et enfin `write memory`. **Ne jamais enregistrer avant d'avoir annulé le minuteur** : on graverait l'erreur dans la pierre.
:::

{{step:ch24-minuteur-annule}}

::: warning
L'erreur symétrique existe : tout s'est bien passé, on est content, on part déjeuner… et on a oublié `reload cancel`. Le routeur redémarre à 12 h 10, en plein service. Mettez une alarme à votre téléphone en même temps que le minuteur.
:::

### Exercice

Activez l'archivage sur `SW-ACCUEIL`, enregistrez, et rapatriez sa configuration sur votre poste à côté de celle du routeur.

::: info
**Correction.**

{{step:ch24-ex-accueil}}

{{step:ch24-ex-sauver}}

{{step:ch24-ex-copie}}

Deux fichiers de texte. Rangez-les dans un outil de gestion de versions comme Git, automatisez la copie chaque nuit, et vous aurez l'histoire complète de votre réseau, ligne par ligne.
:::

### En résumé

- `archive` garde les versions précédentes ; `show archive config differences` dit ce qui a changé.
- `configure replace` revient en arrière ; `copy … running-config` ne fait qu'ajouter.
- Une copie hors de l'équipement, protégée, et relue.
- `reload in` avant un geste risqué, `reload cancel` après l'avoir vérifié, `write memory` en dernier.
