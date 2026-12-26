## Mener l'enquête

« Gratuit ? Comment ça, gratuit ? » Le patron a posé sa tasse, ce qui n'arrive jamais. Aucune alerte n'est partie cette nuit : pour nos machines, tout va bien. Quelqu'un a pourtant changé la vitrine.

Vous savez chercher, compter, trier. Il vous manque une **méthode**, c'est-à-dire un ordre dans lequel poser les questions. C'est l'objet de ce chapitre.

### Le crime, d'abord

Pour enquêter, il faut un crime, et dans notre laboratoire personne ne le commettra à votre place. Vous allez donc jouer les deux rôles : l'intrus le soir, l'enquêteur le matin.

Tout commence par un petit service. Margot voulait pouvoir modifier la page d'accueil sans vous déranger. Vous étiez pressé, vous l'avez ajoutée au groupe `sudo` :

{{step:ch25-faveur}}

Le soir venu, tout le monde rentre chez soi. À dix-neuf heures deux, quelqu'un s'assoit devant `PC-ADMIN` et essaie quelques mots de passe :

{{step:ch25-essais}}

::: info
`sshpass` donne le mot de passe à `ssh` sans attendre qu'on le tape. C'est pratique dans un laboratoire. Ailleurs, évitez-le : le mot de passe reste dans l'historique du terminal.
:::

Trois refus. Puis il en essaie un quatrième, et la porte s'ouvre. Il change un mot dans la vitrine :

{{step:ch25-farce}}

Enfin, il efface ses traces. `truncate -s 0` ramène un fichier à zéro octet :

{{step:ch25-gomme}}

Maintenant, oubliez tout ce que vous venez de taper. Il est huit heures du matin, et vous ne savez rien.

### 1. Constater

On ne part pas d'une théorie, on part d'un fait. Que voient les clients ?

{{step:ch25-vitrine}}

La cliente avait raison. Le fichier de la page peut-il nous en dire plus ?

{{step:ch25-fichier}}

`ls -l` donne l'heure de la dernière modification : hier soir, dix-neuf heures deux. Voilà notre premier point fixe. Allons lire le journal de la machine à cette heure-là :

{{step:ch25-vide}}

::: question
Le journal commence hier à dix-neuf heures ? Et pas un seul mot de passe refusé ? Où est passé tout le reste ?
:::

Effacé. Et c'est déjà un indice : un journal ne se vide pas tout seul en pleine soirée. Celui qui a fait cela savait où regarder, et il avait les droits de `root`.

Il ignorait une chose, en revanche. Au moment où il effaçait ces lignes, elles étaient déjà parties.

### 2. Changer de témoin

Passons sur `SRV-LOGS`. Tout ce que `sudo` exécute y laisse une ligne avec le mot `COMMAND=` :

{{step:ch25-commandes}}

La première commande change la vitrine, la seconde efface les journaux. La gomme elle-même a laissé une trace !

::: remember
On peut effacer le journal de la machine que l'on attaque. On n'efface pas celui d'une machine où l'on n'est jamais entré. C'est la raison d'être d'un collecteur.
:::

### 3. Tirer le fil

Ces lignes nomment un compte, `margot`. Comment est-il entré ?

{{step:ch25-portes}}

Trois refus, à quatre secondes d'intervalle, puis un succès, et toujours la même adresse : `192.168.10.20`. C'est notre fil. Une bonne enquête avance ainsi, d'un indice au suivant : du fichier à l'heure, de l'heure à la commande, de la commande au compte, du compte à l'adresse.

### 4. Reconstituer la soirée

Rassemblons maintenant **tous** les tiroirs autour de cette heure. Les dates commencent par l'année, donc `sort` suffit à les remettre dans l'ordre :

{{step:ch25-frise}}

`cut` ne garde que l'heure et la fin de la ligne. En quelques lignes, toute la scène est là. C'est ce qu'on appelle une **frise chronologique**, et c'est le cœur de toute enquête. Elle n'est possible que parce que nos horloges sont d'accord : si `SRV-WEB` avait cinq minutes de retard, l'effet passerait avant la cause.

### 5. Se méfier des évidences

« Margot ! crie le patron. Je n'aurais jamais cru… »

Doucement. Que disent vraiment les journaux ? Qu'on a utilisé le **compte** de Margot, depuis `PC-ADMIN`. Ils ne disent pas qui était assis devant le clavier. Et deux détails sonnent faux : à dix-neuf heures deux, Margot était dans son train, et surtout elle connaît son mot de passe. Pourquoi se serait-elle trompée trois fois ?

La vraie question devient donc : qui d'autre connaissait ce mot de passe ? Cherchons-le dans nos propres tiroirs :

{{step:ch25-secret}}

Aïe. Le voilà, en toutes lettres, dans `/var/log/securite.log`, le fichier que nous avons décidé de garder un an. C'est l'étourderie du chapitre 20 : Margot l'avait tapé à la place de son nom, et sshd l'avait consciencieusement noté. Depuis, il suffisait de lire.

::: warning
Un compte n'est pas une personne. Un journal prouve ce que des machines ont fait ; pour les humains, il faut aller leur parler. Une accusation injuste fait plus de dégâts qu'une vitrine gratuite.
:::

Le patron va donc poser quelques questions, sans crier. À dix heures, le neveu devient tout rouge. Il voulait faire une surprise à ses copains. Il avait trouvé le mot de passe en « regardant les logs, comme on lui avait appris ».

### 6. Mettre les preuves à l'abri

Nos tiroirs tournent : dans quelques semaines, `logrotate` jettera ces fichiers. Faisons-en une copie, et prenons ses empreintes :

{{step:ch25-scelle}}

`sha256sum` calcule une **empreinte**, soixante-quatre caractères qui changent du tout au tout si l'on modifie une seule lettre. Notez-la, envoyez-la au patron, imprimez-la : dans six mois, vous pourrez prouver que personne n'a retouché la copie.

{{step:ch25-verifie}}

### 7. Réparer, puis refermer

Réparer, c'est rétablir la vitrine. Refermer, c'est faire en sorte que cela ne recommence pas : un mot de passe connu de tous ne vaut plus rien, et Margot n'avait pas besoin de tous les pouvoirs pour changer un prix.

{{step:ch25-remede}}

`passwd -l` (*lock*) verrouille le compte, le temps que Margot vienne choisir un nouveau mot de passe. Vérifions que l'ancien ne sert plus à rien :

{{step:ch25-ferme}}

Et votre propre passage, lui, est-il noté ?

{{step:ch25-traces}}

Bien sûr. L'enquêteur aussi laisse des traces, et c'est très bien ainsi.

### Le rapport

Une enquête se termine par un texte court, que le patron peut lire debout. Cinq lignes suffisent :

| | |
|---|---|
| **Quoi** | La page d'accueil a annoncé « gratuite » pendant treize heures. |
| **Quand** | Hier, de 19 h 02 à 8 h ce matin. |
| **Comment** | Avec le compte `margot`, depuis `PC-ADMIN`, resté ouvert. Son mot de passe se lisait dans nos journaux. |
| **Preuve** | Les journaux de `SRV-WEB` reçus par `SRV-LOGS`, copiés et scellés. |
| **Et maintenant** | Page rétablie, compte verrouillé, droits retirés. Reste à faire : verrouiller les écrans et limiter qui lit les journaux. |

Remarquez ce qui n'y figure pas : le neveu. Son nom, vous l'avez dit au patron, de vive voix.

::: summary
- Une enquête suit un ordre : constater, changer de témoin, tirer le fil, reconstituer, douter, conserver, réparer.
- On part d'un fait daté, puis on passe d'un indice au suivant : une heure, une commande, un compte, une adresse.
- `sort` sur des dates bien écrites suffit à bâtir une **frise chronologique** de toutes les machines.
- Un journal nomme un compte, jamais une personne.
- `sha256sum` prend l'empreinte d'une preuve et permet de vérifier qu'elle n'a pas changé.
- Un rapport tient en cinq lignes : quoi, quand, comment, preuve, suite.
:::

La vitrine est réparée, Margot a reçu des excuses et un paquet de moka, et le neveu nettoie les machines à café jusqu'à Pâques. Tout est bien qui finit bien.

Puis vient le dimanche.
