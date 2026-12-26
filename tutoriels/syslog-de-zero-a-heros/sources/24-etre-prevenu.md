## Être prévenu

La fumée dans l'atelier est arrivée à `SRV-LOGS` en moins d'une seconde. Elle est classée, datée, archivée, et même lisible dans un tableur. Pourtant, personne n'a bougé. Un journal attend qu'on vienne le lire, et lorsqu'il y a le feu, on ne lit pas : on court.

Il nous faut donc quelqu'un qui aille chercher le patron. Un facteur, par exemple.

### Engager un facteur

Sur un serveur Linux, le facteur s'appelle souvent **Postfix**. C'est un serveur de messagerie : on lui confie une lettre, et il se débrouille pour la porter. Il est déjà installé sur `SRV-LOGS`, mais il dort. Avant de le réveiller, regardons sous quel nom il signera, puis donnons-lui le bon :

{{step:ch24-nom}}

Ce nom de `Server1` lui avait été donné à la fabrication, bien avant que la machine s'appelle `SRV-LOGS`. `postconf` lit les réglages de Postfix, et `postconf -e` (*edit*) les modifie. Un expéditeur mal nommé est la première raison pour laquelle un courriel finit à la poubelle.

Ouvrons maintenant une boîte aux lettres au patron, et envoyons-lui un mot :

{{step:ch24-patron}}

Sous Linux, une boîte aux lettres est un simple fichier texte, rangé dans `/var/mail`. Au-dessus de la ligne vide se trouve l'enveloppe, c'est-à-dire **l'en-tête** : qui écrit, à qui, quand, et par où la lettre est passée. En dessous, le message.

::: info
Dans notre laboratoire, la lettre ne quitte pas la machine. Dans une vraie entreprise, on indiquerait à Postfix le serveur de messagerie de la maison, avec le réglage `relayhost`, et le patron recevrait tout cela sur son téléphone. Rien d'autre ne changerait dans ce chapitre.
:::

### Le journal prend la plume

rsyslog sait écrire dans des fichiers et parler à d'autres machines. Il sait aussi envoyer des courriels, grâce au module `ommail` (*output module, mail*). Voici notre règle :

{{step:ch24-regle}}

Vous savez presque tout lire. Deux modèles, comme au chapitre 15 : l'un pour l'objet, l'autre pour le corps, où `\n` passe à la ligne. Une condition : la gravité doit valoir 2 ou moins, soit `crit`, `alert` et `emerg`. Et une action `ommail`, qui confie la lettre au programme `sendmail`. Celui-ci porte le nom du logiciel d'Eric Allman, rencontré au tout premier chapitre, mais ici c'est Postfix qui répond.

::: question
Pourquoi 2 ? Nos alertes s'arrêtaient à 3, `err`.
:::

Parce qu'un fichier ne se fatigue jamais, et qu'un humain, si. Une imprimante sans encre peut attendre demain matin ; la fumée, non. Posez-vous toujours la même question : *est-ce que je veux être réveillé pour cela ?*

La règle est rangée dans un jeu nommé `courriel`. Appelons-la tout en haut de notre tri :

{{step:ch24-appel}}

Et rallumons un peu de fumée :

{{step:ch24-fumee}}

{{step:ch24-recu}}

Tout tient dans l'objet : la gravité, la machine, le programme. Le patron sait à quoi s'en tenir avant même d'ouvrir le message.

### Trop d'alertes tuent l'alerte

Peu après, le torréfacteur s'emballe. Son programme, consciencieux, prévient à chaque degré :

{{step:ch24-four}}

{{step:ch24-deluge}}

Vingt courriels en une seconde. Que fait le patron au deuxième ? Il soupire. Au dixième ? Il coupe le son. Le jour où la réserve brûlera, le son sera toujours coupé.

::: remember
Une alerte de trop est plus dangereuse qu'une alerte en moins : elle apprend à ne plus regarder.
:::

rsyslog a prévu un réglage, à ajouter à l'action. `action.execOnlyOnceEveryInterval` signifie : « n'agis qu'une fois par période de tant de secondes ». Prenons dix minutes :

{{step:ch24-intervalle}}

Le four recommence…

{{step:ch24-four-bis}}

… et, une minute plus tard, un tuyau cède dans la réserve :

{{step:ch24-fuite}}

Voyons la boîte du patron :

{{step:ch24-silence}}

Un seul courriel de plus pour le four, au lieu de vingt. Bravo ! Et la fuite d'eau ?

Elle est bien dans `alertes.log`. Mais **aucun courriel n'est parti**. Le réglage ne fait pas la différence entre les messages. L'action venait de servir pour le four, elle s'est donc reposée dix minutes, et l'eau a coulé.

::: error
`action.execOnlyOnceEveryInterval` compte pour l'action tout entière, et non pour chaque sorte de message. Un bavard peut ainsi masquer une vraie urgence.
:::

La solution : donner au bavard sa propre action. Lui seul sera limité, et tous les autres auront la voie libre.

{{step:ch24-a-part}}

Rejouons la même matinée :

{{step:ch24-four-ter}}

{{step:ch24-fuite-bis}}

{{step:ch24-entendue}}

Un courriel pour le four, un pour l'eau. Voilà un patron bien informé, et encore de bonne humeur.

### Et si le facteur est en grève ?

Une alerte emprunte un chemin, et tout chemin peut être coupé. Arrêtons Postfix :

{{step:ch24-greve}}

{{step:ch24-greve-message}}

Le message est-il perdu ? `mailq` (*mail queue*) montre les lettres en attente :

{{step:ch24-file}}

La lettre patiente dans la **file d'attente** du facteur, exactement comme nos messages RELP au chapitre 19. Il suffit qu'il reprenne le travail :

{{step:ch24-reprise}}

Et si vous cherchez un jour où est passé un courriel, vous savez déjà où regarder. Le facteur aussi tient un journal :

{{step:ch24-journal}}

`status=sent` : la lettre est dans la boîte.

### Le bilan du matin arrive par la poste

Il nous reste une promesse à tenir. Au chapitre 21, nous voulions être prévenus **avant** que le disque ne soit plein. Notre script `bilan` s'en aperçoit chaque matin à sept heures, mais il l'écrit dans un journal que personne n'ouvre à sept heures.

Or `cron` a une habitude bien pratique : si une commande affiche quelque chose, il l'envoie par courriel. Il suffit d'afficher les mauvaises nouvelles, et elles seules. C'est le rôle de `-s` (*stderr*) : `logger` envoie le message au journal **et** l'affiche. `MAILTO`, lui, désigne le destinataire :

{{step:ch24-bilan}}

Lançons le bilan à la main. Tout va bien, il doit donc se taire :

{{step:ch24-calme}}

Quelqu'un dépose alors son film de vacances sur le serveur :

{{step:ch24-gros}}

Attendons sept heures du matin…

{{step:ch24-matin}}

L'objet nomme la machine et la commande, et la dernière ligne dit tout. `<11>` est la priorité que nous avons appris à calculer au chapitre 6 : 1 × 8 + 3, soit `user` et `err`.

Il reste de la place, il fait jour, et l'on sait quoi faire :

{{step:ch24-menage}}

::: warning
Une seule panne échappe encore à ce système : celle de `SRV-LOGS` lui-même. Un mort n'envoie pas de courriel. Dans une vraie entreprise, une **autre** machine vérifie de temps en temps que le collecteur répond. Celui qui surveille doit aussi être surveillé.
:::

::: summary
- Postfix porte les courriels. Une boîte aux lettres est un fichier de `/var/mail`.
- Le module `ommail` transforme un message de journal en courriel. Un bon objet évite d'avoir à ouvrir la lettre.
- On ne réveille quelqu'un que pour ce qui mérite de le réveiller.
- `action.execOnlyOnceEveryInterval` limite une action entière. Un programme bavard mérite son action à lui.
- `mailq` montre les lettres en attente, `/var/log/mail.log` raconte leur voyage.
- `cron` envoie par courriel ce qu'une commande affiche, à l'adresse de `MAILTO`.
:::

Le lendemain, à huit heures, le téléphone du patron sonne. Ce n'est ni le four, ni l'eau, ni le disque, et ce n'est même pas un courriel. C'est une cliente. Elle voudrait savoir s'il est bien vrai que, chez Mirabelle, aujourd'hui, tout est gratuit.
