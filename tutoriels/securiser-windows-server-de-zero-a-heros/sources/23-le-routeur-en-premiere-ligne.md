## Le routeur en première ligne

Le patron est passé devant la baie. « Et cette boîte-là, avec les trois câbles, elle est sécurisée ? » Silence dans la pièce. Depuis le début du livre, nous n'avons parlé que du serveur. Le routeur, lui, fait passer tout le monde, dans tous les sens, sans rien demander.

Imaginez un immeuble. Nous avons posé une excellente serrure sur la porte de l'appartement 10. La porte de la rue, elle, est grande ouverte, et les autres appartements ont une serrure moyenne. C'est ce que nous allons corriger.

### Ce que le pare-feu Windows ne protège pas

Le pare-feu de `SRV-ARPEGE` protège `SRV-ARPEGE`. Et le reste du cabinet ? Installons-nous chez le pirate et regardons les autres machines :

{{step:ch23-dehors}}

Trois mauvaises nouvelles :

- `PC-ADMIN`, le poste qui a toutes les clés, répond au ping depuis Internet ;
- `SRV-SAUVEGARDE` offre son SSH au monde entier, et le port 1521, une base de données dont personne ne nous avait parlé ;
- le routeur lui-même a un port ouvert : 23, Telnet. Une administration à distance **en clair**, mot de passe compris.

::: question
**Pourquoi ne pas installer un pare-feu sur chaque machine ?**

Il en faut un aussi. Mais une imprimante, une caméra ou un vieux boîtier n'en ont pas. Et chaque machine ajoutée demain sera une machine de plus à régler sans se tromper. Le routeur voit passer **tout** ce qui change de réseau : une règle posée là protège d'un coup tout ce qui se trouve derrière.
:::

### Faire connaissance

Double-cliquez sur `R-ARPEGE`. L'invite se termine par `>` : on peut regarder un peu. `enable` ouvre le mode d'administration, et l'invite se termine alors par `#`.

{{step:ch23-routeur}}

Aucun mot de passe n'a été demandé pour `enable`. Notez-le, nous y reviendrons.

Les trois interfaces d'abord, elles serviront à chaque étape :

| Interface | Regarde vers | Réseau |
|-----------|--------------|--------|
| `GigabitEthernet0/0` | les bureaux | `192.168.10.0` |
| `GigabitEthernet0/1` | les serveurs | `192.168.20.0` |
| `GigabitEthernet0/2` | Internet | `203.0.113.0` |

Et quatre comptes : `alice`, `bob`, `carl` et `dave`. Personne ne porte ces noms au cabinet. L'installateur d'il y a dix ans, peut-être ? Le chapitre 5 nous a appris quoi faire d'un compte sans propriétaire. Chaque chose en son temps : d'abord la porte de la rue.

### Une liste d'accès, comment ça marche

Sur un routeur Cisco, le filtre s'appelle une **liste d'accès**, ou ACL (*Access Control List*). C'est une feuille d'instructions donnée au portier :

- il la lit **de haut en bas**, et s'arrête à la **première ligne** qui correspond ;
- si aucune ligne ne correspond, c'est non. Une ligne invisible, `deny ip any any`, termine toutes les listes ;
- une liste ne fait **rien** tant qu'elle n'est pas accrochée à une interface, dans un sens. `in` : ce qui **entre dans le routeur** par cette interface. `out` : ce qui en **sort**.

Placez-vous dans le routeur pour choisir le sens. Ce qui vient d'Internet **entre** par `GigabitEthernet0/2`. Filtrer en `in`, c'est refuser dès le paillasson, avant même que le routeur cherche où livrer le paquet.

Une ligne s'écrit toujours dans le même ordre : `permit` ou `deny`, le protocole, **d'où**, **vers où**, et parfois un port. Les réseaux s'écrivent avec un masque **à l'envers** : dans `192.168.0.0 0.0.255.255`, un `0` veut dire « doit être identique » et un `255` « peu importe ». `any` désigne tout le monde, et `host` une seule adresse.

::: info
Le pare-feu Windows et le routeur ne raisonnent pas pareil. Sous Windows, l'ordre des règles ne compte pas, et un blocage l'emporte toujours sur une autorisation. Sur le routeur, seul l'**ordre** compte. Retenez cette différence, elle va nous jouer un tour dans dix minutes.
:::

### Première liste : ce qui vient d'Internet

Le cabinet ne publie rien. Aucun site web, aucun service. La liste est donc courte :

{{step:ch23-internet}}

Ligne par ligne :

- **10** : un paquet qui arrive d'Internet en se disant `192.168.…` ment. Ces adresses n'existent que chez nous. Dehors, l'imposteur ;
- **20** : `established` laisse passer les paquets TCP qui **répondent**. Sans cette ligne, on pourrait poser des questions à Internet, mais jamais entendre la réponse ;
- **30** : la même chose pour le ping ;
- **40** : tout le reste est refusé, et `log` l'écrit au journal. La ligne invisible aurait refusé aussi, mais sans rien dire.

{{step:ch23-pirate}}

`filtered` partout, et le ping reçoit un poli « paquet filtré », signé du routeur. Le routeur s'est protégé lui-même au passage : son Telnet n'est plus visible non plus, car la liste s'applique aussi aux paquets qui lui sont **destinés**.

Il a tout noté :

{{step:ch23-compteurs}}

`(… matches)` compte les paquets arrêtés par chaque ligne. Et chaque ligne du journal donne l'expéditeur, la destination, et entre parenthèses les ports. Quelqu'un frappe à la porte 22 du serveur de sauvegarde : nous le savons maintenant.

Le cabinet, lui, peut-il encore sortir ?

{{step:ch23-sortir}}

Oui. `PC-ADMIN` ouvre une connexion **vers** Internet, et la réponse rentre par la ligne 20.

::: warning
`established` n'a pas de mémoire. Le routeur regarde si le paquet **a l'air** d'une réponse, à ses drapeaux TCP, sans vérifier que quelqu'un avait posé la question. Un pirate peut donc fabriquer un paquet qui passe. Il n'ouvrira pas de connexion avec, mais il pourra chatouiller une machine. Voilà pourquoi le pare-feu du serveur garde son poste : deux portiers valent mieux qu'un.
:::

### Deuxième liste : les bureaux

Les menaces ne viennent pas toutes de dehors. Si le poste de Marie attrape un virus, celui-ci sera **dans** le réseau des bureaux. Que doit pouvoir atteindre ce réseau, côté serveurs ? Le chapitre 15 y a répondu : les partages (445), le bureau à distance (3389), et WSUS (8530) pour les mises à jour. Le poste d'administration garde tous les accès, et lui seul peut parler au routeur en SSH.

{{step:ch23-bureaux}}

Tout y est. Marie décroche son téléphone avant même que nous ayons posé le clavier.

{{step:ch23-compta-coupee}}

::: question
**Les trois autorisations sont pourtant écrites. Qu'est-ce qui cloche ?**

Relisez comme le portier : de haut en bas, en vous arrêtant à la première ligne qui correspond. Cherchez avant de lire la suite.
:::

{{step:ch23-ordre}}

La ligne 30 refusait **tout** ce qui va vers les serveurs. Les autorisations venaient après : le portier ne les lisait jamais. Le compteur du premier affichage le prouve : des refus sur la ligne 30, et aucun nombre en face des suivantes.

Les numéros vont de dix en dix, et c'est fait exprès. On retire la ligne 30 avec `no 30`, et on la repose en **100**, après les autorisations. Les lignes 110 et 120 permettent ensuite au cabinet de naviguer sur le web. Comme le refus vers les serveurs est placé **avant**, elles n'ouvrent rien de ce côté-là.

{{step:ch23-compta-revient}}

Partages, bureau à distance et mises à jour fonctionnent. L'administration à distance (5986) et le serveur de sauvegarde restent fermés à Marie, qui n'en a pas besoin. Elle nous a remerciés d'avoir réparé la panne. Nous n'avons pas précisé qui l'avait causée.

::: remember
Du plus précis au plus général. Et après chaque modification, on **essaie** depuis une machine concernée : le routeur ne vous dira jamais qu'une ligne ne sert à rien.
:::

### Troisième liste : les serveurs

Voici la liste que tout le monde oublie. Un serveur reçoit des questions, et il y répond. Pourquoi irait-il se promener sur Internet ?

Le jour où un pirate s'installe sur un serveur, son programme doit **sortir** : recevoir des ordres, envoyer les fichiers volés. Au chapitre 17, c'est bien vers l'extérieur que `clients.csv` s'était échappé.

{{step:ch23-serveurs}}

Les serveurs peuvent répondre aux bureaux, et c'est tout. Une seule sortie : `SRV-ARPEGE` peut ouvrir des connexions HTTPS (443), pour aller chercher les correctifs et les signatures antivirus.

::: info
Cette porte 443 est un compromis. Le routeur ne sait pas distinguer Microsoft d'un site de pirate : il ne lit que des adresses et des numéros. Les grandes entreprises placent là un **proxy**, qui vérifie aussi le nom des sites visités.
:::

Essayons de nous échapper depuis le serveur :

{{step:ch23-fuite}}

Ni Internet, ni les postes des bureaux. En revanche, `SRV-SAUVEGARDE` répond toujours. Le routeur n'y est pour rien : les deux serveurs sont sur le **même réseau** et se parlent directement, par le commutateur. Un routeur ne filtre que ce qui le traverse.

{{step:ch23-fuite-vue}}

Un serveur qui tente soudain de sortir est l'un des meilleurs signaux d'alarme qui soient. Vous verrez peut-être aussi des lignes vers `192.168.20.1`, port 53 : ce sont des demandes de noms (DNS), adressées à un routeur qui n'a jamais su y répondre. Rien de méchant : juste un réglage oublié que le journal vient de nous montrer.

### Protéger le portier

Reste le routeur lui-même. Qui le contrôle peut effacer nos trois listes en trois secondes. Commençons par les comptes :

{{step:ch23-comptes}}

- les quatre inconnus sont partis ;
- `enable secret` met enfin un mot de passe sur le mode d'administration ;
- `adm-tech` a son compte, avec un mot de passe **différent** de celui de Windows. Privilège 15 : le maximum ;
- `service password-encryption` brouille les mots de passe qui traîneraient en clair dans la configuration. C'est un cache-misère contre les regards par-dessus l'épaule. `secret`, lui, garde une vraie empreinte.

Ensuite, remplaçons Telnet par SSH, et choisissons **qui** peut s'y connecter :

{{step:ch23-ssh}}

Le routeur a besoin d'un nom de domaine et d'une paire de clés pour chiffrer. Les quatre lignes `ip ssh server algorithm` écartent les algorithmes d'un autre âge : un client SSH récent refuserait d'ailleurs de s'en servir. Puis `line vty 0 4` désigne les cinq accès à distance du routeur :

- `login local` exige un compte ;
- `transport input ssh` interdit Telnet ;
- `access-class ADMINISTRATION in` n'écoute que `PC-ADMIN` ;
- `exec-timeout 10 0` raccroche après dix minutes de silence.

{{step:ch23-ssh-admin}}

{{step:ch23-ssh-compta}}

Le technicien entre, chiffré, depuis son poste. Depuis celui de la comptabilité, rien.

### Se taire

Un routeur bavarde beaucoup. Il annonce son modèle et sa version à ses voisins par CDP, il peut servir une page web d'administration, et il explique poliment ses refus. Côté Internet, moins on en dit, mieux on se porte :

{{step:ch23-services}}

`show cdp interface` ne montre plus l'interface d'Internet. Et avec `no ip unreachables`, le pirate n'a même plus droit à une réponse :

{{step:ch23-silence}}

Plus de « paquet filtré » : du silence. Ses balayages dureront plus longtemps, et il ne saura pas ce qui l'arrête.

### Enregistrer, deux fois

Sur un routeur, chaque commande agit **tout de suite**, mais elle disparaît à la première coupure de courant. La configuration active s'appelle `running-config`. Celle du prochain démarrage, `startup-config`. Il faut copier l'une vers l'autre :

{{step:ch23-enregistrer}}

::: warning
Cet oubli est un classique, et il se paie des mois plus tard : une coupure de courant, et le routeur redémarre sans ses listes. Tout **marche**, et c'est bien le problème : personne ne remarque que la porte est rouverte.
:::

La seconde copie va ailleurs, pour le jour où le routeur tombera en panne :

{{step:ch23-copie}}

Ce fichier contient des empreintes de mots de passe et le plan de nos défenses : il se range avec la même prudence que le reste.

### Est-ce que tout marche encore ?

Un rempart qui empêche les gens de travailler ne tient pas une semaine. Refaisons le tour, machine par machine. L'administration :

{{step:ch23-bilan-admin}}

{{step:ch23-bilan-technicien}}

Le serveur, ses mises à jour et notre contrôle habituel :

{{step:ch23-bilan-serveur}}

`SRV-SAUVEGARDE`, qui doit toujours pouvoir lire le partage :

{{step:ch23-bilan-sauvegarde}}

Et enfin le pirate :

{{step:ch23-bilan-pirate}}

Trois machines, trois mille ports, trois fois rien. Voici le tableau à coller dans la baie :

| Depuis | Vers | Autorisé |
|--------|------|----------|
| Internet | le cabinet | les réponses, rien d'autre |
| les bureaux | `SRV-ARPEGE` | partages, bureau à distance, WSUS, ping |
| les bureaux | Internet | web |
| `PC-ADMIN` | les serveurs et le routeur | tout côté serveurs, SSH côté routeur |
| les serveurs | les bureaux | les réponses |
| `SRV-ARPEGE` | Internet | HTTPS, pour les mises à jour |

Le patron repasse. « Alors, la boîte ? » Elle filtre, elle note, et elle ne parle plus aux inconnus. Il paraît que c'est aussi ce qu'il recommande à ses clients.

Mais le routeur et le serveur écrivent maintenant beaucoup de choses, et personne ne les lit. C'est justement le sujet du prochain chapitre.

### À vous de jouer

**1. La ligne qui ne sert à rien.** Sophie vous demande si `PC-COMPTA` pourrait joindre le serveur de sauvegarde en SSH, juste pour un essai. Un collègue ajoute la ligne qu'il faut, à la fin de la liste :

{{step:ch23-exo-trop-tard}}

Et rien ne change :

{{step:ch23-exo-refus}}

La ligne est pourtant juste : bonne source, bonne destination, bon port. Lisez la liste, trouvez pourquoi, et faites en sorte que l'essai passe. Ensuite, retirez tout.

**2. Qui a dit non ?** Deux essais échouent, l'un depuis `PC-COMPTA`, l'autre depuis `PC-ADMIN` :

{{step:ch23-exo-compta}}

{{step:ch23-exo-admin}}

Nous avons maintenant **deux** gardes : le routeur et le pare-feu de Windows. Pour chaque essai, lequel des deux a refusé ? Trouvez une preuve, pas une impression.

### Correction

**1. La ligne qui ne sert à rien.**

{{step:ch23-exo-lire}}

Un routeur lit de haut en bas et s'arrête à la **première** ligne qui correspond. La ligne 100 interdit tout le réseau des serveurs ; elle est lue avant la 130, qui ne le sera jamais. Le compteur le montre : la 100 compte des correspondances, la 130 n'en affiche aucune. Il faut passer devant :

{{step:ch23-exo-avant}}

{{step:ch23-exo-passe}}

Au chapitre 12, l'ordre des règles de Windows ne changeait rien. Ici, il change tout. C'est la différence entre les deux gardes, et la source de bien des soirées perdues.

L'essai est fini, le serveur de sauvegarde retrouve sa tranquillité :

{{step:ch23-exo-retirer}}

**2. Qui a dit non ?** Chaque garde tient son carnet. Celui du routeur d'abord :

{{step:ch23-exo-routeur}}

La première ligne est un vieux souvenir du pirate, venu d'Internet. La seconde nous intéresse : l'essai de `PC-COMPTA` y est, refusé par le routeur : le paquet n'a jamais atteint le serveur. Celui de `PC-ADMIN` n'y est pas, car la première ligne de notre liste laisse passer ce poste vers les serveurs. Cherchons-le chez Windows :

{{step:ch23-exo-serveur}}

`DROP` : c'est le pare-feu de Windows qui a refusé. Du côté du poste, les deux pannes se ressemblent parfaitement ; `TcpTestSucceeded` vaut `False` dans les deux cas. Sans les carnets, vous auriez une chance sur deux de modifier le mauvais appareil, et de passer l'après-midi à vous demander pourquoi rien ne bouge.

::: summary
- Le pare-feu d'une machine ne protège qu'elle. Le routeur filtre **tout ce qui change de réseau**, mais rien de ce qui reste dans le même.
- Une ACL se lit **de haut en bas**, s'arrête à la première ligne qui correspond, et se termine par un refus invisible. Elle n'agit qu'une fois accrochée à une interface, en `in` ou en `out`.
- `established` laisse rentrer les réponses, sans mémoire : il ne remplace pas le pare-feu du serveur.
- Les autorisations précises d'abord, le refus général ensuite. Les numéros de ligne permettent de corriger : `no 30`, puis `100 deny …`.
- On filtre aussi ce qui **sort** des serveurs : c'est par là que partent les fichiers volés.
- Le routeur se protège comme un serveur : comptes nommés, `enable secret`, SSH seul, `access-class`, services inutiles éteints.
- `write memory` après chaque changement, une copie ailleurs, et un essai depuis **chaque** machine.
:::
