## Un seul registre : AAA et RADIUS

Comptons. Sept équipements, trois personnes : vingt et un comptes à créer. Un départ, sept suppressions, et *celui qu'on oublie*. Dans une entreprise de deux cents équipements, c'est ingérable, et c'est là que naissent les comptes fantômes d'Alice et de Bob.

L'idée est de tenir **un registre**, à un seul endroit, et que chaque équipement vienne y poser ses questions.

### Trois questions

**AAA**, ce sont trois questions, dans l'ordre :

1. ***Authentication*** : qui êtes-vous ?
2. ***Authorization*** : qu'avez-vous le droit de faire ?
3. ***Accounting*** : qu'avez-vous fait, et quand ?

Et **RADIUS** (RFC 2865 et 2866) est la langue dans laquelle un équipement les pose à un serveur.

<figure><img src="figures/radius.svg" alt="L'équipement interroge le registre central, et se rabat sur ses comptes locaux si celui-ci ne répond pas"/><figcaption>L'équipement ne connaît plus personne : il demande</figcaption></figure>

### Le registre

Un logiciel libre très répandu, **FreeRADIUS**, est déjà installé sur `SRV-MUSEE` :

{{step:ch20-paquet}}

On lui présente d'abord ceux qui ont le droit de **l'interroger**, avec un secret partagé :

{{step:ch20-clients}}

Puis les personnes :

{{step:ch20-users}}

La ligne `Cisco-AVPair = "shell:priv-lvl=15"` est la réponse à la deuxième question : vous arrivez au niveau 15, Adèle au niveau 1. Notez aussi que votre mot de passe **central** est différent de celui des comptes locaux ; nous verrons pourquoi.

::: warning
`Cleartext-Password` : les mots de passe sont en clair dans ce fichier. Pour apprendre, c'est commode. En production, on y range des empreintes, ou mieux, on branche FreeRADIUS sur l'annuaire de l'entreprise, et ce serveur devient l'une des machines les mieux gardées de la maison.
:::

{{step:ch20-demarrer}}

`freeradius -C` relit la configuration sans la lancer : faites-le toujours avant de redémarrer. Un petit essai sur place, avant d'impliquer le réseau :

{{step:ch20-radtest}}

`Access-Accept`. Le registre fonctionne.

### L'équipement pose ses questions

{{step:ch20-routeur}}

C'est plus long, mais tout se lit :

- `radius server` décrit le serveur, ses ports et le secret partagé ;
- `aaa group server radius MUSEE` en fait un groupe, où l'on pourrait en mettre deux ;
- `ip radius source-interface` fixe l'adresse d'où partent les questions. Sans elle, le routeur pourrait se présenter sous une autre de ses adresses, que le registre ne connaît pas ;
- `aaa authentication login default group MUSEE local` : demande au registre, et **s'il ne répond pas**, consulte tes comptes locaux ;
- `aaa accounting exec …` : signale chaque entrée et chaque sortie.

Avant de se déconnecter, on **teste** :

{{step:ch20-test-aaa}}

{{step:ch20-adele}}

Adèle n'a jamais été créée sur ce routeur, et la voilà, au niveau 1. Et vous, avec le mot de passe central :

{{step:ch20-admin}}

::: question
Et si j'emploie mon ancien mot de passe, celui du compte local ?
:::

{{step:ch20-ancien}}

Refusé. Comprenez bien pourquoi : le registre **a répondu**, et il a dit non. `local` n'est pas un « ou bien », c'est un « en cas de silence ».

::: remember
Dans une liste `group MUSEE local`, on ne passe au suivant que si le précédent **ne répond pas**. Un « non » est une réponse. Sinon, il suffirait de se tromper pour essayer une autre porte.
:::

{{step:ch20-serveurs}}

### La troisième question

{{step:ch20-compta}}

Qui, début, fin, durée. Ce registre-là est ailleurs que sur l'équipement : quelqu'un qui efface ses traces sur le routeur ne les efface pas ici.

### Et si le registre tombe ?

C'est *la* question. Arrêtons-le.

{{step:ch20-panne}}

{{step:ch20-secours}}

Vous êtes entré, avec cette fois le mot de passe **local**. Le routeur a posé sa question, attendu, renoncé, et sorti le compte de secours :

{{step:ch20-panne-journal}}

`DEAD` : il ne perdra plus de temps à le solliciter pendant cinq minutes (`deadtime 5`).

Voilà pourquoi les deux mots de passe sont différents. Le compte local est une **clé sous verre** : un secret long, rangé dans un coffre, dont on ne se sert que le jour où le registre est en panne. Et son usage doit se remarquer.

{{step:ch20-retour}}

::: error
**Impossible d'entrer après `aaa new-model`, ni par le registre, ni en local.** Vous avez écrit `group MUSEE` sans `local`, et le registre ne répond pas. Il reste la console et la procédure de récupération du constructeur, c'est-à-dire une très longue soirée.
:::

::: info
**TACACS+** est l'autre grand protocole de cette famille, venu de Cisco. Il sépare les trois questions, chiffre tout l'échange, et sait autoriser **commande par commande**. On le préfère souvent pour administrer des équipements, et RADIUS pour les accès des utilisateurs, comme le Wi-Fi ou le VPN.
:::

### Exercice

Branchez `R-SECOURS` sur le registre, puis connectez-vous dessus avec le compte d'Adèle.

::: info
**Correction.**

{{step:ch20-ex}}

{{step:ch20-ex-essai}}

Un seul geste sur le registre, et Adèle peut consulter tous les routeurs qui lui font confiance. Un seul geste aussi pour lui retirer cet accès.
:::

### En résumé

- AAA : qui êtes-vous, qu'avez-vous le droit de faire, qu'avez-vous fait.
- RADIUS centralise les réponses ; `radius server`, un groupe, puis les listes `aaa`.
- `local` en dernier recours, avec un mot de passe **différent**, gardé sous verre.
- Un refus n'est pas une panne : on ne passe au suivant qu'en cas de silence.
- On teste (`test aaa`) avant de fermer sa session.
