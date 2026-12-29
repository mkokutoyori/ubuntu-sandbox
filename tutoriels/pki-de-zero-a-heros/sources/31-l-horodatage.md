## L'horodatage

Un concurrent présente une recette d'affinage. La même que la nôtre, mot pour mot. « Nous l'avons depuis trois ans », dit-il. Anselme est furieux : c'est la sienne ! Il sort son cahier, daté de sa main.

Une date écrite de sa main ne prouve rien. Ce qu'il faut, c'est un **témoin** : quelqu'un qui n'a pas d'intérêt dans l'affaire, et qui dise « ce document existait, tel quel, à telle heure ». C'est le métier d'une **autorité d'horodatage**, en anglais *TSA*.

### Pourquoi cela concerne la PKI

Il y a une seconde raison, plus sournoise. Le certificat d'Inès vit un an. Dans trois ans, quelqu'un vérifie la lettre qu'elle a signée. Le certificat est expiré : refusé. Pire : un voleur qui aurait trouvé sa vieille clé pourrait signer une lettre aujourd'hui, en réglant son horloge deux ans en arrière.

Avec un témoin, tout s'éclaire : « cette signature existait **avant** l'expiration, et avant la révocation ». Elle reste bonne. C'est ce qui permet à un logiciel signé en 2020 de s'installer encore.

### Monter le guichet du temps

{{step:ch31-certificat}}

Le métier `timeStamping` doit être seul et **critique** : la norme (RFC 3161) l'exige. Une clé qui date ne fait que dater.

### Une question sans rien révéler

Anselme ne veut montrer sa recette à personne, pas même au témoin. Il n'envoie que son **empreinte** :

{{step:ch31-question}}

Une empreinte, un nombre au hasard pour ne pas recevoir une vieille réponse, et une demande : « joins ton certificat ». Le témoin ne saura jamais ce qu'il a daté.

### La réponse

{{step:ch31-reponse}}

En vrai, l'aller et le retour passent par HTTP, en une fraction de seconde. Nous les avons portés à la main pour les voir. Ouvrons l'enveloppe :

{{step:ch31-lire}}

L'empreinte de la question, une heure, un numéro, et la signature du témoin. `Accuracy` est honnête : « à une seconde près ». Tout repose sur l'horloge du serveur : une TSA qui se trompe d'heure ment avec une signature valable.

### Devant le juge

{{step:ch31-verifier}}

La recette d'origine : `OK`. La même avec du cumin : l'empreinte ne correspond plus.

::: question
Mais ce témoin, c'est nous ! Le concurrent va rire.
:::

Il aura raison. Un témoin ne vaut que s'il est **indépendant**. Notre TSA convient pour nos propres archives. Pour convaincre un tribunal, il faut un tiers reconnu. En Europe, le règlement eIDAS définit un horodatage « qualifié », fourni par un prestataire contrôlé, et présumé exact : c'est à celui qui le conteste de prouver l'erreur.

::: info
Le certificat du témoin finit par expirer, lui aussi. Les archives de longue durée se font donc **re-dater** tous les quelques années, avant la fin, avec des algorithmes récents : un jeton qui protège le document *et* le jeton précédent. Comme un vernis que l'on repasse.
:::

::: summary
- Un jeton d'horodatage dit : « cette **empreinte** existait à cette heure ». Il ne dit pas qui a écrit, ni si c'est vrai.
- Il permet à une signature de survivre à l'expiration de son certificat.
- Le métier `timeStamping`, seul et critique, une horloge juste, et un témoin indépendant.
- Le témoin ne voit jamais le document.
:::
