# Avant-propos {.frontmatter}

Lundi matin, huit heures cinq. Le patron de la Brûlerie Mirabelle vous attend devant la machine à café, une tasse dans chaque main et une mine de lendemain de tempête.

« Dimanche, vers trois heures du matin, plus rien ne marchait. La boutique en ligne était injoignable, les commandes ne partaient plus, et ce matin tout est revenu tout seul. Qu'est-ce qui s'est passé ? Et surtout : est-ce que ça va recommencer ? »

Deux scénarios sont possibles à partir de là.

Dans le premier, vous haussez les épaules. Le routeur a redémarré, le serveur aussi, personne n'a rien noté, et ce qui s'est passé à trois heures du matin restera un mystère. Vous promettez de « surveiller ». Dimanche prochain, rebelote.

Dans le second, vous vous installez devant **un seul** terminal, celui du serveur qui reçoit les journaux de toutes les machines de l'entreprise. Vous tapez une commande, puis deux. Vous lisez, dans l'ordre exact où elles se sont produites, les plaintes du routeur, du commutateur, du serveur web et du poste de la comptabilité. À trois heures deux, une interface est tombée ; à trois heures deux et une seconde, le serveur web a perdu sa passerelle ; à trois heures quatorze, quelqu'un a tenté quarante fois de se connecter en SSH avec le compte `admin`. Dix minutes plus tard, vous apportez au patron une explication, une preuve et une solution.

**Ce cours a un seul objectif : faire de vous la personne du second scénario.**

### À qui s'adresse ce cours ?

À vous, si vous administrez (ou allez administrer) un réseau, même petit : un routeur, deux ou trois commutateurs, quelques serveurs Linux et des postes Windows. Technicien d'une PME, étudiant en réseaux, administrateur système qui découvre qu'on lui a confié « aussi le réseau », curieux qui veut comprendre ce que racontent ces fameux *logs* dont tout le monde parle : peu importe. Comme son nom l'indique, ce cours part de **zéro**.

Voici ce que je suppose que vous savez déjà :

- ce qu'est une adresse IP, même si vous hésitez encore un peu sur les masques ;
- vous servir d'un terminal : taper une commande, appuyer sur Entrée et lire ce qu'elle répond.

Et c'est tout ! Vous n'avez **pas** besoin de savoir configurer un routeur Cisco, ni de connaître Linux sur le bout des doigts, ni d'avoir déjà ouvert PowerShell. Tout ce dont nous aurons besoin sera expliqué au moment où il devient utile, ni avant, ni après.

::: question
Et « héros », alors, ça veut dire quoi ?
:::

Ça veut dire qu'à la fin de ce cours, vous saurez :

- lire les journaux d'une machine Linux, d'un équipement Cisco et d'un poste Windows, et comprendre chacune de leurs lignes ;
- décortiquer un message syslog octet par octet : sa priorité, sa *facility*, sa gravité, son horodatage ;
- monter un serveur central qui reçoit les journaux de tout le parc, et y faire parler les routeurs, les commutateurs, les serveurs et les postes ;
- trier ces journaux comme vous l'entendez : un fichier par machine, un fichier par gravité, une alerte pour ce qui compte vraiment ;
- fiabiliser l'ensemble : horloges synchronisées, transport qui ne perd rien, chiffrement, rotation des fichiers ;
- et surtout, **mener une enquête** : retrouver dans des milliers de lignes les trois qui expliquent un incident.

Pas mal pour quelqu'un qui part de zéro, non ?

### Un laboratoire dans votre navigateur

Apprendre à centraliser des journaux en lisant un livre, c'est comme apprendre à faire du vélo par correspondance : on comprend l'idée, mais on tombe au premier virage. Il faut configurer, provoquer des pannes, regarder ce qui arrive (ou ce qui n'arrive pas), se tromper et recommencer. Or monter chez soi un routeur Cisco, deux commutateurs, des serveurs Linux et des postes Windows, ça coûte cher et ça prend de la place.

Tout ce cours se pratique donc dans **Ubuntu Sandbox**, un simulateur de réseau qui fonctionne entièrement dans votre navigateur. Vous y trouverez un routeur et deux commutateurs **Cisco** (IOS 15), des serveurs et un poste **Linux** (Ubuntu 22.04, avec rsyslog et journald), et des machines **Windows** (Windows 11 et Windows Server 2022, avec PowerShell 7), reliés par de vrais câbles virtuels. Les messages syslog qui circulent entre eux sont de vrais datagrammes, que vous pourrez même capturer et décortiquer.

Toutes les commandes de ce cours ont été tapées dans ce laboratoire, et **toutes les sorties que vous lirez ont été produites par le simulateur**, dans l'ordre où vous allez les taper. Si vous suivez le cours pas à pas, vous devez obtenir la même chose, aux dates, heures et numéros de processus près, qui changent forcément d'une fois sur l'autre.

::: info
Le simulateur reproduit aussi fidèlement que possible le comportement des vrais systèmes : mêmes commandes, mêmes fichiers de configuration, mêmes messages. Mais un simulateur reste un simulateur. Quand un détail diffère de ce que vous verriez sur une vraie machine, je vous le signalerai.
:::

### Comment lire ce cours

Le cours est découpé en cinq parties, qu'il vaut mieux lire dans l'ordre :

1. **Premiers pas avec les journaux.** À quoi servent les journaux, comment chaque système (Linux, Cisco, Windows) tient les siens, et à quoi ressemble un message syslog quand on le regarde de très près.
2. **Centraliser.** Monter un serveur de journaux et y faire converger tout le parc.
3. **Trier et mettre en forme.** Ranger les messages reçus : par machine, par gravité, par contenu.
4. **Fiabiliser et sécuriser.** Des horloges justes, un transport qui ne perd rien, des échanges chiffrés, des fichiers qui ne remplissent pas le disque.
5. **Exploiter.** Chercher, compter, alerter, et mener l'enquête de A à Z.

Chaque chapitre se termine par un petit résumé, et chaque partie par un **TP** : un exercice plus long, que je vous encourage vivement à faire *avant* de lire la correction. C'est en se trompant qu'on apprend, et dans le laboratoire, se tromper ne coûte rien.

Tout au long du cours, vous croiserez ces encadrés :

::: info
Une information complémentaire, un détail intéressant, une précision.
:::

::: warning
Attention, piège ! Lisez bien ces encadrés : ils vous éviteront des nuits blanches.
:::

::: question
Une question que vous êtes sans doute en train de vous poser.
:::

::: error
Un message d'erreur que vous risquez de rencontrer, et ce qu'il veut dire.
:::

::: remember
Une chose à retenir absolument. Si vous ne deviez garder qu'une phrase du chapitre, ce serait celle-là.
:::

Les commandes sont présentées dans des cadres comme celui-ci, avec l'**invite** (le début de ligne que la machine affiche avant ce que vous tapez) :

```console
root@srv-logs:~# hostname
srv-logs
```

L'invite vous dit **où** taper la commande :

| Invite | Où êtes-vous ? |
|--------|----------------|
| `root@srv-logs:~#` | dans le terminal du serveur Linux `srv-logs`, en tant qu'administrateur (`root`) |
| `R-MIRABELLE#` | sur le routeur Cisco, en mode privilégié |
| `R-MIRABELLE(config)#` | sur le routeur Cisco, en mode de configuration |
| `PS C:\Users\User>` | dans PowerShell, sur une machine Windows |

Vous ne tapez évidemment que ce qui suit l'invite ; le reste, c'est ce que la machine vous répond.

### Le fil rouge : la Brûlerie Mirabelle

Un cours sur les journaux sans réseau à surveiller, ce serait un peu triste. Tout au long de ce cours, nous allons donc nous occuper du réseau d'un petit torréfacteur, **la Brûlerie Mirabelle**. Une boutique en ligne qui vend du café en grains, un atelier où tournent les torréfacteurs, une comptabilité qui ne supporte pas qu'on perde une facture, et un patron qui veut savoir, chaque fois que quelque chose casse, **ce qui s'est passé**.

Vous venez d'être recruté pour vous occuper de l'informatique. Votre première mission : « Fais en sorte que plus jamais on ne se demande ce qui s'est passé. »

Au travail !
