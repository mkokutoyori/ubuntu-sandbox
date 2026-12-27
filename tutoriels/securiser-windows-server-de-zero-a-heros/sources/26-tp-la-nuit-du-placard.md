## TP : la nuit du placard

Ce matin, le fichier des clients n'est plus dans le partage de la comptabilité. Sophie est en larmes, le patron aussi, Marie cherche un coupable et tout le monde regarde Julien.

Cette fois, nous n'allons pas deviner. Nous allons **lire**. Ce TP est une enquête : quatre scènes à jouer, que vous taperez sans trop réfléchir, puis dix questions auxquelles seuls les journaux répondront.

### La scène

::: warning
Vous jouez le rôle de l'intrus, dans votre laboratoire et sur vos propres machines. Rien de ce qui suit ne se fait ailleurs.
:::

L'après-midi, le technicien passe vérifier que tout va bien sur l'écran du serveur, dans le placard. Le téléphone sonne, il s'en va :

{{step:ch26-apres-midi}}

Il est tard maintenant, le cabinet est vide. Devant le poste de la comptabilité, quelqu'un tâtonne, puis trouve :

{{step:ch26-nuit}}

Quatre minutes plus tard, il ouvre le placard où ronronne le serveur, et trouve l'écran allumé :

{{step:ch26-visite}}

Et avant de partir, il passe la gomme :

{{step:ch26-gomme}}

Fermez la fenêtre. Vous n'avez rien vu, vous venez d'arriver au bureau.

### Le cahier des charges

Le patron veut un rapport d'une page. Il doit répondre à ceci :

1. Quel est le premier signe que quelque chose s'est passé ?
2. Le journal du serveur peut-il nous aider ?
3. Quand le journal a-t-il été effacé, et avec quel compte ?
4. Qui a lu, puis effacé `clients.csv`, et à quelle heure ?
5. De quelle machine venaient ces connexions ? Y a-t-il eu des essais ratés ?
6. L'intrus a-t-il créé un compte ? Lequel, avec quels pouvoirs ?
7. Quelles commandes a-t-il tapées ?
8. A-t-il prévu de revenir ?
9. Mettez la preuve à l'abri.
10. Fermez tout ce qu'il a laissé ouvert.

Essayez vraiment avant de lire la suite. Une heure passée à chercher dans ces lignes vous apprendra plus que ce chapitre.

### Indices

- La ronde du matin commence toujours par le même script.
- La copie des journaux est dans `/var/log/distants`, sur `SRV-SAUVEGARDE`.
- Chaque ligne commence par la date, la machine, le numéro d'enregistrement et le **numéro d'événement**. `grep ' 4720 '`, avec les espaces, ne se trompe pas de colonne.
- `grep -oE` n'affiche que le morceau qui correspond. C'est précieux quand une ligne fait mille caractères.
- Pour les connexions : 4624 et 4625. Pour les fichiers : 4663. Pour les programmes : 4688. Pour les tâches : 4698.
- Une tâche planifiée raconte dans sa définition ce qu'elle lance.

### Correction

#### 1. Le premier signe

{{step:ch26-matin}}

`Journal efface : 1 fois`. Personne n'efface un journal par distraction. Avant même d'ouvrir un fichier, nous savons qu'un administrateur a voulu cacher quelque chose cette nuit.

#### 2. Ce que dit le serveur

{{step:ch26-local}}

Le 1102 donne le compte, et c'est tout. Zéro événement de fichier, de compte ou de tâche : la gomme a bien fait son travail. Sans le chapitre 25, l'enquête s'arrêterait ici, devant une page blanche.

#### 3. L'heure de la gomme

Passons sur `SRV-SAUVEGARDE` :

{{step:ch26-effacement}}

La même information, au même instant, mais dans un fichier que l'intrus n'a pas pu toucher. Voilà notre borne de fin. Tout ce qui nous intéresse se trouve juste **avant**.

#### 4. Le fichier

{{step:ch26-fichier}}

Lecture, puis effacement, dans la même minute, avec le compte de **sophie**. Il a donc une **copie** des clients : c'est une fuite de données, pas seulement une suppression. Notez-le dans le rapport, le patron devra peut-être prévenir ces clients.

::: question
C'est donc Sophie ?
:::

Attendez la question suivante.

#### 5. D'où venait-il ?

{{step:ch26-origine}}

Trois échecs sur `adm-tech`, puis une réussite avec `sophie`, le tout depuis **192.168.10.20** : `PC-COMPTA`, le poste que partagent Marie et Sophie. Regardez l'heure : le cabinet était fermé depuis longtemps.

Rappelez-vous le chapitre 17 : le mot de passe de Sophie avait déjà circulé, et nous avions écrit qu'il fallait le changer. L'avez-vous fait ? Nous non plus. Il est peut-être aussi sur un papier, collé sous le clavier.

Remarquez les trois essais. **Trois**, pas cinq : il connaissait notre limite de verrouillage, et s'est arrêté avant.

#### 6. Le compte en trop

{{step:ch26-compte}}

`support`, créé puis ajouté aux administrateurs en quelques secondes, par **adm-tech**. C'est écrit dans *Subject*, celui qui demande.

::: question
L'intrus avait donc trouvé le mot de passe du technicien ?
:::

Non, et c'est le plus joli indice de l'enquête. Cherchons les dernières ouvertures de session de `adm-tech`, réussies ou non :

{{step:ch26-technicien}}

Trois échecs, trois **4625**, et ensuite **rien**. Pas un seul 4624. Or `adm-tech` agit quatre minutes plus tard. La seule explication : une session était déjà ouverte, celle que le technicien n'avait pas fermée l'après-midi. L'intrus n'a pas forcé la porte, il a trouvé la chaise encore tiède.

#### 7. Les commandes

{{step:ch26-programmes}}

La ligne de commande vaut toutes les explications : une console élevée, la création du compte, puis ses pouvoirs. Dans le placard, l'UAC n'a rien arrêté : devant l'écran d'un administrateur, il suffit de répondre « oui ». On y lit même le mot de passe choisi pour `support`. L'inconvénient du chapitre 24 est devenu un avantage, et c'est exactement pour cela que ce fichier est illisible aux curieux.

Il manque `wevtutil`. La gomme a emporté sa propre ligne, écrite juste avant l'effacement et pas encore envoyée. Le 1102 parle pour elle.

#### 8. Prévu de revenir

{{step:ch26-tache}}

Une tâche au nom rassurant, `MajImprimante`, réactive le compte `support` tous les soirs. Si nous nous étions contentés de désactiver ce compte, il serait revenu chaque nuit, et nous aurions cru à un fantôme.

#### 9. La preuve

{{step:ch26-preuve}}

Une copie en lecture seule, et son **empreinte**. Si quelqu'un met le fichier en doute, il suffira de la recalculer : un seul caractère changé donnerait un résultat complètement différent. Notez-la sur le rapport, à la main s'il le faut.

::: info
On copie la preuve **avant** de réparer. Réparer écrit de nouveaux événements, et une enquête se relit souvent plusieurs semaines plus tard.
:::

#### 10. Fermer

{{step:ch26-fermer}}

Dans l'ordre : la tâche d'abord, sinon elle rétablirait le compte ; le compte ensuite ; et enfin la liste des administrateurs, où `support` ne figure plus.

{{step:ch26-secrets}}

`net user sophie *` demande le mot de passe sans l'afficher, et sans l'écrire dans le journal. Celui de Sophie était connu, il change aujourd'hui. Celui du technicien n'a jamais été trouvé : ce sont ses **habitudes** qui changent. On ne quitte pas un serveur sans fermer sa session, ou au moins sans la verrouiller avec `Windows + L`.

### Le rapport

Une page, comme promis :

> Cette nuit, une personne utilisant le poste de la comptabilité a essayé trois mots de passe sur le compte du technicien, sans succès, puis s'est connectée avec celui de Sophie. Elle a copié le fichier des clients et l'a effacé. Quatre minutes plus tard, elle a utilisé la session du technicien, restée ouverte sur l'écran du serveur. Elle a créé un administrateur nommé `support`, préparé son retour quotidien, puis effacé le journal du serveur. La copie des journaux est intacte et protégée. Le compte, la tâche et le mot de passe ont été traités ce matin. **Les données des clients sont à considérer comme divulguées.**

Relisez-le bien : il n'accuse **personne**. Il parle d'« une personne » connectée avec le compte de Sophie, parce que c'est tout ce que les journaux savent. Le patron accuse Julien ? Les journaux, eux, n'ont pas vu Julien. Pour mettre un visage, il faudrait la porte d'entrée, une caméra, ou une seconde preuve d'identité au moment de la connexion. Accuser au-delà des preuves est la faute la plus grave d'un enquêteur.

Et le fichier des clients ? Nous n'en avons aucune sauvegarde. Par chance, l'intrus a oublié sa copie sur le poste de la comptabilité. Marie la remet à sa place :

{{step:ch26-retour}}

Un voleur distrait n'est pas une stratégie. Nous reparlerons de sauvegardes.

Il reste une réparation que PowerShell ne fera pas : **une serrure au placard**, et plus aucun papier sous les claviers.

### Le tableau, enfin

Souvenez-vous du chapitre 4 et de ses dix défauts. Le voici, vingt-deux chapitres plus tard :

| N° | Défaut | Gravité | État |
|----|--------|---------|------|
| 1 | Un compte oublié (`stagiaire`) est encore actif | élevée | **fermé** (chapitre 5) |
| 2 | Trop de comptes administrateurs | critique | **fermé** (chapitres 5 et 9) |
| 3 | Aucune exigence sur les mots de passe, aucun verrouillage | critique | **fermé** (chapitre 6) |
| 4 | Le partage `Compta` est ouvert à tous en contrôle total | critique | **fermé** (chapitres 7 et 8) |
| 5 | Cinq ports ouverts à tout le réseau | élevée | **fermé** (chapitres 15 et 16) |
| 6 | Pare-feu qui laisse tout entrer par défaut | critique | **fermé** (chapitre 16) |
| 7 | Échanges SMB non signés | moyenne | **fermé** (chapitre 8) |
| 8 | Bureau à distance ouvert à tous | élevée | **fermé** (chapitres 11 et 12) |
| 9 | Audit incomplet | moyenne | **fermé** (chapitre 24) |
| 10 | Journaux ni surveillés ni exportés | moyenne | **fermé** (chapitre 25) |

Dix sur dix. Et pourtant, un intrus est entré cette nuit. Ce n'est pas une contradiction : la sécurité n'empêche pas tout. Elle oblige à faire du bruit, elle garde la trace, et elle réduit une catastrophe à une mauvaise matinée.

La fin du laboratoire est enregistrée dans `labs/26-fin-de-la-partie-6.json`.

::: summary
- Une enquête part d'un **signe** (ici le 1102) et remonte le temps à partir de lui.
- On travaille sur la **copie distante** : le journal local appartient à celui qui a pris la machine.
- On suit un fil : fichier → compte → adresse d'origine → programmes → retour prévu.
- On met la preuve à l'abri, avec son **empreinte**, avant de réparer.
- On supprime d'abord ce qui **recrée** l'accès (la tâche), ensuite l'accès lui-même.
- Un rapport nomme des comptes et des machines, jamais plus que ce qui est prouvé.
- Les dix défauts sont fermés. Il reste à vivre avec : lire, chaque matin.
:::
