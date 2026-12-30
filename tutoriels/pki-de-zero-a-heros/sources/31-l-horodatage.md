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

### Que signe-t-on, au juste ?

Lisez bien ce que dit le jeton, et ce qu'il ne dit pas :

| Le jeton affirme | Le jeton n'affirme pas |
| --- | --- |
| cette empreinte m'a été présentée | que j'ai vu le document |
| à cette heure, à la précision près | qu'il n'existait pas **avant** |
| avec ce numéro, que je n'ai donné qu'une fois | que son contenu est vrai |
| selon cette politique | qui en est l'auteur |

La deuxième ligne compte pour Anselme. Le jeton prouve que la recette existait **au plus tard** ce jour-là. Il ne prouve pas que le concurrent ne l'avait pas la veille. Pour gagner, il faut avoir daté tôt. C'est une habitude à prendre, pas un remède d'urgence.

### Devant le juge

{{step:ch31-verifier}}

La recette d'origine : `OK`. La même avec du cumin : l'empreinte ne correspond plus.

::: question
Mais ce témoin, c'est nous ! Le concurrent va rire.
:::

Il aura raison. Un témoin ne vaut que s'il est **indépendant**. Notre TSA convient pour nos propres archives. Pour convaincre un tribunal, il faut un tiers reconnu. En Europe, le règlement eIDAS définit un horodatage « qualifié », fourni par un prestataire contrôlé, et présumé exact : c'est à celui qui le conteste de prouver l'erreur.

### Dater une signature

Reprenons la lettre d'Inès, et mettons les deux idées ensemble. L'ordre des gestes est toujours le même :

1. Inès **signe** le document ;
2. on envoie au témoin l'empreinte **de la signature**, pas celle du document ;
3. on range le jeton avec la signature.

Trois ans plus tard, on vérifie à rebours. Le jeton est-il bon ? Alors la signature existait à cette date. Le certificat d'Inès était-il valide **ce jour-là**, et pas encore révoqué ? Alors la signature compte. On ne demande plus « est-il valide aujourd'hui ? », mais « l'était-il à ce moment ? ». Voilà pourquoi il faut aussi garder les listes de révocation de l'époque.

C'est ainsi que l'on signe les logiciels. Un éditeur qui oublie l'horodatage ne s'aperçoit de rien le jour même. Il s'en aperçoit le matin où son certificat expire, quand tous les programmes d'installation qu'il a livrés deviennent suspects d'un seul coup.

::: info
Le certificat du témoin finit par expirer, lui aussi. Les archives de longue durée se font donc **re-dater** tous les quelques années, avant la fin, avec des algorithmes récents : un jeton qui protège le document *et* le jeton précédent. Comme un vernis que l'on repasse.
:::

::: summary
- Un jeton d'horodatage dit : « cette **empreinte** existait à cette heure ». Il ne dit pas qui a écrit, ni si c'est vrai.
- Il permet à une signature de survivre à l'expiration de son certificat.
- Le métier `timeStamping`, seul et critique, une horloge juste, et un témoin indépendant.
- Le témoin ne voit jamais le document.
:::
