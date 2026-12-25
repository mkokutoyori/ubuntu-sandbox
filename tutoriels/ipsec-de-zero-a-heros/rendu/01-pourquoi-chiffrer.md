# Partie 1 : Les fondations {.part}

::: part-intro
Avant de construire un tunnel, il faut savoir *contre qui* on creuse. Dans cette première partie, nous allons nous mettre à la place de l'espion et lire, sans effort, ce qui voyage en clair. Puis nous ferons le tour du laboratoire, nous ouvrirons la boîte à outils du cryptographe, nous apprendrons à deux machines à se fabriquer un secret en public, et nous soulèverons enfin le capot d'IPsec. Au bout du chemin : notre premier tunnel.
:::

## Pourquoi chiffrer ?

« Pourquoi chiffrer ? » La question a l'air bête. Tout le monde sait qu'il faut protéger ses communications, non ?

Oui… et pourtant, la recette de la farine de Tréval a voyagé en clair. Non par bêtise : par confort. L'envoi marchait, il marchait depuis des années, et rien, absolument rien, ne signalait un problème. C'est le propre de l'espionnage : quand on vous vole un sac de farine, il manque un sac. Quand on vous vole une recette, il ne manque rien.

Alors, avant de parler de tunnels, passons de l'autre côté. Pendant ce chapitre, l'espion, ce sera **vous**.

### Quatre moulins et un secret

La farine de Tréval n'est pas un blé, c'est un mélange. Chaque moulin apporte sa part :

| Moulin | Ce qu'il apporte | Son réseau |
|--------|------------------|------------|
| **Tréval**, le siège | l'assemblage, les commandes, la comptabilité | `10.10.0.0/24` |
| **Kermaric** | le froment tendre | `10.20.0.0/24` |
| **Ancelin** | le petit épeautre | `10.30.0.0/24` |
| **Brézac** | le seigle, et le laboratoire d'analyses | `10.40.0.0/24` |

Les proportions exactes, et surtout ce qu'on fait subir au seigle avant de le moudre, c'est **la recette**. Elle dort dans un coffre à Tréval. Enfin, elle dormait.

Car il y a aussi un cinquième lieu, dont personne ne vous avait parlé en vous embauchant : un petit serveur loué chez un hébergeur, `SRV-EXTRANET`, à l'adresse `203.0.113.22`. Les Moulins l'appellent « le casier ». On y dépose un fichier le matin, un collègue le ramasse l'après-midi. C'est Gaspard qui l'a installé, il y a dix ans, avec un protocole qui avait déjà vingt-cinq ans de trop : **FTP**.

### Le trajet d'un fichier

Yannick est à l'hôtel. Avant d'aller dîner, il va déposer dans le casier la commande d'une boulangerie. Installons-nous à son clavier, sur `NOMADE-LNX`, et demandons d'abord par où passeront ses paquets.

::: info
Pour taper ces commandes avec moi, il vous faut le laboratoire. Son chargement est expliqué au début du chapitre suivant : trois clics, et vous revenez ici. Vous pouvez aussi vous contenter de lire, mais ce serait dommage. On retient mieux ce qu'on a volé soi-même.
:::

```console
root@nomade-lnx:~# traceroute -n 203.0.113.22
traceroute to 203.0.113.22 (203.0.113.22), 30 hops max, 60 byte packets
 1  192.168.1.1  0.003 ms  0.003 ms  0.003 ms
 2  203.0.113.5  0.005 ms  0.004 ms  0.004 ms
 3  198.18.0.1  0.009 ms  0.007 ms  0.007 ms
 4  203.0.113.22  0.011 ms  0.010 ms  0.010 ms
```

`traceroute` énumère les routeurs traversés, dans l'ordre :

1. `192.168.1.1` : la box de l'hôtel ;
2. `203.0.113.5` : le routeur de l'opérateur de l'hôtel ;
3. `198.18.0.1` : un autre opérateur, celui de l'hébergeur ;
4. `203.0.113.22` : le casier, enfin.

Trois intermédiaires. Trois entreprises que Yannick ne connaît pas, avec lesquelles il n'a rien signé, et dont chacune fait passer ses paquets d'une main à l'autre.

L'image classique est celle de la **carte postale**. Vous écrivez au dos, vous la glissez dans une boîte, et vous faites confiance : le facteur, le centre de tri, le facteur suivant, la concierge. Aucun n'a *besoin* de la lire pour la transporter. Tous le *peuvent*. Un paquet IP ordinaire, c'est exactement cela.

::: question
Mais mon opérateur est une entreprise sérieuse ! Il ne va pas lire mes paquets un par un !
:::

Sans doute pas. Mais il n'y a pas que lui sur le chemin, et `traceroute` ne montre pas tout. Il ne montre que les **routeurs**, les équipements qui acceptent de répondre « c'est moi ». Un commutateur, un câble dérivé, un équipement compromis, une borne Wi-Fi « gratuite » tenue par votre voisin de table : tout cela est **invisible** dans la liste ci-dessus.

Et justement. Entre l'étape 2 et l'étape 3, il y a quelqu'un.

### Dans la peau de l'espion

Dans le laboratoire, les trois opérateurs se rejoignent sur un vieil équipement nommé `COEUR`. C'est un **concentrateur** (*hub*), un appareil simplet qui répète à tout le monde ce qu'il entend de quelqu'un. Sur ce concentrateur est branchée une machine Linux que personne n'a jamais remarquée : `ECOUTE`.

Asseyez-vous. Craquez-vous les doigts. Ouvrez le terminal d'`ECOUTE` et lancez **tcpdump**, le magnétophone des réseaux :

```console
root@ecoute:~# tcpdump -i eth0 -n -w lundi.pcap &
[1] 57
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

Décortiquons cette commande, car nous allons nous en servir pendant tout le livre :

- `tcpdump` capture les paquets qui passent sur une carte réseau ;
- `-i eth0` choisit la carte (*interface*) ;
- `-n` demande d'afficher les adresses telles quelles, sans chercher les noms ;
- `-w lundi.pcap` écrit (*write*) la capture dans un fichier au lieu de l'afficher ;
- `&`, enfin, lance la commande en arrière-plan : le magnétophone tourne, et vous gardez la main.

Le magnétophone tourne. Retournons à l'hôtel. Yannick rédige sa commande et la dépose dans le casier avec `curl`, un couteau suisse qui sait parler FTP :

```console
root@nomade-lnx:~# cat > commande.txt <<'EOF'
Commande 1187 - Boulangerie Le Gall
Froment tendre : 40 tonnes
EOF
root@nomade-lnx:~# curl -s -T commande.txt ftp://yannick:Froment1902@203.0.113.22/
```

Aucun message : en FTP comme ailleurs, pas de nouvelles, bonnes nouvelles. `-T` (*transfer*) envoie un fichier, `-s` (*silent*) fait taire la barre de progression, et l'adresse contient tout le nécessaire : le protocole, l'identifiant, le mot de passe, la machine.

Puis Yannick remarque un autre fichier, posé là par le siège à l'intention des quatre moulins. Une petite relecture avant de dormir ?

```console
root@nomade-lnx:~# curl -s ftp://yannick:Froment1902@203.0.113.22/recette-farine-de-treval.txt
FARINE DE TREVAL - recette de 1902 - CONFIDENTIEL
Froment tendre de Kermaric ........ 70 %
Petit epeautre d'Ancelin .......... 22 %
Seigle de Brezac ..................  8 %
Le secret : torrefier le seigle 12 minutes a 160 degres.
```

La voilà, la fameuse recette. 1902, trois céréales, et le secret du seigle torréfié. Yannick la lit, hoche la tête, ferme son portable et descend dîner.

De votre côté, arrêtez le magnétophone :

```console
root@ecoute:~# kill %1
root@ecoute:~# 105 packets captured
105 packets received by filter
0 packets dropped by kernel
ls -l lundi.pcap
-rw-r--r-- 1 root root 11747 Dec 28 07:32 lundi.pcap
[1]+  Done                    tcpdump -i eth0 -n -w lundi.pcap
```

`kill %1` arrête la tâche de fond numéro 1. Avant de partir, `tcpdump` rend ses comptes : tant de paquets capturés, aucun de perdu. Ne vous étonnez pas s'il les affiche *après* l'invite : il travaille en arrière-plan, et il vous coupe un peu la parole. Continuez à taper comme si de rien n'était. (La ligne `[1]+  Done`, un peu plus tard, vient du terminal : la tâche numéro 1 est terminée.)

Votre récolte tient dans un petit fichier, `lundi.pcap`. Voyons ce qu'il contient.

### La récolte

Commençons par la conversation entre l'hôtel et le serveur FTP, qui se tient sur le port 21. `tcpdump -r` (*read*) relit une capture, et `grep` ne garde que ce qui nous intéresse :

```console
root@ecoute:~# tcpdump -n -r lundi.pcap 'tcp port 21' | grep -oE 'FTP: (USER|PASS|230).*'
reading from file lundi.pcap, link-type EN10MB (Ethernet), snapshot length 262144
FTP: USER yannick
FTP: PASS Froment1902
FTP: 230 Login successful.
FTP: USER yannick
FTP: PASS Froment1902
FTP: 230 Login successful.
```

::: question
Euh… c'est le mot de passe ? Là, en toutes lettres ?
:::

En toutes lettres. FTP date de 1971, une époque où Internet réunissait quelques universités qui se connaissaient toutes par leur prénom. Le client annonce son nom (`USER`), puis son mot de passe (`PASS`), et personne n'a jugé utile de les cacher. Le serveur répond `230 Login successful`, ce qui a l'extrême obligeance de nous **confirmer** que le mot de passe est le bon.

Deux connexions, deux fois le même mot de passe. Et les fichiers ? La commande `strings` extrait d'un fichier tout ce qui ressemble à du texte :

```console
root@ecoute:~# strings lundi.pcap | grep -E 'Commande|tonnes|\.\.\. |secret'
Commande 1187 - Boulangerie Le Gall
Froment tendre : 40 tonnes
Froment tendre de Kermaric ........ 70 %
Petit epeautre d'Ancelin .......... 22 %
Seigle de Brezac ..................  8 %
Le secret : torrefier le seigle 12 minutes a 160 degres.
```

Tout y est. La boulangerie, les quarante tonnes, les proportions, le secret du seigle. Vous n'avez rien forcé, rien deviné, rien piraté. Vous avez **écouté**, et personne ne s'en apercevra jamais : à l'hôtel, tout a fonctionné parfaitement.

::: remember
Ce qui voyage en clair appartient à tous ceux qui se trouvent sur le chemin. Et vous ne choisissez pas le chemin.
:::

Voilà donc comment la recette a quitté le coffre. Maëlle Tréval voulait savoir comment ; vous avez la réponse, et il est à peine dix heures.

### Lire, c'est bien ; écrire, c'est mieux

Jusqu'ici, vous avez été discret. Mais vous avez un mot de passe, maintenant. Et un mot de passe, ça ne sert pas qu'à lire.

Restons sur `ECOUTE`. On télécharge la commande de Yannick, on ajoute un tout petit zéro, et on la repose là où on l'a trouvée :

```console
root@ecoute:~# curl -s ftp://yannick:Froment1902@203.0.113.22/commande.txt | sed 's/40 tonnes/400 tonnes/' > fausse.txt
root@ecoute:~# curl -s -T fausse.txt ftp://yannick:Froment1902@203.0.113.22/commande.txt
```

(`sed` remplace un texte par un autre ; `>` range le résultat dans `fausse.txt` ; et `curl -T` dépose ce faux à la place du vrai.)

Le lendemain matin, Yannick vérifie sa commande :

```console
root@nomade-lnx:~# curl -s ftp://yannick:Froment1902@203.0.113.22/commande.txt
Commande 1187 - Boulangerie Le Gall
Froment tendre : 400 tonnes
```

**400 tonnes.** Dix fois trop. Une quinzaine de camions en route vers une boulangerie de quartier, et Yannick qui jure ses grands dieux qu'il avait tapé 40.

Prenez une seconde pour mesurer ce qui vient de se passer, car c'est plus grave que la fuite. Le serveur n'a rien vu d'anormal : quelqu'un s'est présenté avec le bon nom et le bon mot de passe. Pour lui, c'**était** Yannick. Et rien, dans le fichier, ne dit qu'il a été modifié.

::: warning
Tout cela se passe dans un laboratoire simulé, sur des machines qui n'existent pas. Écouter les communications d'autrui sur un vrai réseau est un délit dans à peu près tous les pays du monde, même « pour voir ». Sur votre propre réseau, demandez une autorisation écrite avant de sortir `tcpdump`. Vraiment.
:::

### Quatre dangers, quatre promesses

En dix minutes, nous avons rencontré trois des quatre dangers qui guettent toute communication. Rangeons-les, car toute la suite du livre s'appuie sur ce tableau :

| Le danger | Au moulin | La promesse qui répond |
|---|---|---|
| on **lit** le message | la recette dans `lundi.pcap` | **confidentialité** : seul le destinataire comprend |
| on **modifie** le message | 40 tonnes deviennent 400 | **intégrité** : toute modification se voit |
| on **se fait passer** pour quelqu'un | l'espion entre avec le nom de Yannick | **authenticité** : on sait qui parle |
| on **rejoue** un vieux message | la même commande, renvoyée dix fois | **protection contre le rejeu** : un message ne sert qu'une fois |

Le quatrième mérite un mot, car nous ne l'avons pas encore vu à l'œuvre. Imaginez que l'espion ne comprenne *rien* aux paquets qu'il a enregistrés : tout est chiffré. Il sait seulement qu'à 9 heures, un gros paquet est parti de l'hôtel, et qu'à 10 heures, un camion est sorti du moulin. Le lendemain, il renvoie **le même paquet**, à l'octet près. Il est authentique, il n'a pas été modifié, il est parfaitement chiffré… et un deuxième camion s'en va. On appelle cela un **rejeu** (*replay*). C'est sournois, et il faut une défense exprès.

::: remember
Confidentialité, intégrité, authenticité, protection contre le rejeu. Un tunnel digne de ce nom tient les **quatre** promesses. Un tunnel qui se contente de chiffrer n'en tient qu'une.
:::

Vous serez peut-être surpris d'apprendre que la confidentialité, celle à laquelle tout le monde pense, est rarement la plus importante. Lire la recette, c'est un drame. Mais imaginez un espion capable de *modifier* les ordres d'un automate de meunerie, ou d'une banque. Nous verrons au chapitre 3 qu'il est parfaitement possible de falsifier un message chiffré sans savoir le lire. (Si, si. Et ça prend une ligne.)

### « Il suffit d'utiliser HTTPS ! »

::: question
Tout ça, c'est la faute de FTP. Aujourd'hui, le cadenas est partout : HTTPS, SSH… Pourquoi s'embêter avec IPsec ?
:::

Très bonne objection. Et la première chose que vous ferez en sortant de ce chapitre, c'est en effet d'enterrer ce serveur FTP. Un protocole qui se protège lui-même vaut toujours mieux qu'un protocole tout nu.

Mais regardez le problème de plus près. Aux Moulins, il y a l'application des commandes, l'imprimante d'Ancelin, les sauvegardes de nuit, l'automate du silo qui parle un dialecte inventé en 1998, les téléphones, le partage de fichiers de la comptabilité… Pour protéger tout cela **application par application**, il faudrait que chacune sache chiffrer, que chacune soit bien réglée, et qu'aucune ne soit oubliée. L'automate du silo, lui, ne sait pas chiffrer et n'apprendra jamais.

IPsec prend le problème par l'autre bout. Il ne protège pas une application : il protège **le réseau lui-même**. Il travaille un étage plus bas, au niveau des paquets IP, et tout ce qui voyage dans un paquet IP est protégé d'un coup : HTTP, l'imprimante, l'automate de 1998. Aucune de ces applications n'a besoin de le savoir, et aucune n'a besoin d'être modifiée.

| | HTTPS, SSH | IPsec |
|---|---|---|
| Ce qui est protégé | une conversation d'une application | tout ce qui passe entre deux réseaux |
| Qui s'en occupe | chaque application, sur chaque machine | les deux passerelles, une fois pour toutes |
| L'automate de 1998 | reste tout nu | est protégé sans le savoir |

::: info
Les deux ne s'opposent pas : une page HTTPS qui traverse un tunnel IPsec est protégée deux fois, et c'est très bien ainsi. Le tunnel protège le trajet **entre les deux passerelles**. À l'intérieur de chaque site, entre la passerelle et le serveur, les paquets redeviennent ordinaires, et c'est HTTPS qui prend le relais.
:::

### Et les adresses privées ?

Il y a une seconde raison, plus terre à terre. Les réseaux des moulins portent des adresses en `10.x.x.x`. Ce sont des adresses **privées** : elles sont réservées à l'usage interne, et aucun opérateur ne sait où les livrer. Un poste d'Ancelin ne peut donc même pas *adresser* un paquet à un serveur de Brézac. Il n'y a pas de route. Nous le constaterons dès le prochain chapitre.

Un tunnel règle les deux problèmes à la fois. La passerelle d'Ancelin prend le paquet privé tout entier, l'enferme dans une enveloppe opaque, et écrit dessus une adresse **publique** : celle de la passerelle de Brézac. L'opérateur transporte l'enveloppe sans savoir ce qu'elle contient. À l'arrivée, la passerelle de Brézac l'ouvre, en sort le paquet d'origine et le remet à son destinataire. Pour les deux postes, tout se passe comme s'ils étaient dans le même bâtiment.

C'est ce qu'on appelle un **VPN**, un réseau privé virtuel (*Virtual Private Network*) : *privé* parce que personne d'autre n'y entre, *virtuel* parce qu'aucun câble n'a été tiré.

::: info
Il existe plusieurs façons de fabriquer un VPN. IPsec est la doyenne normalisée (ses premières normes datent de 1995), et surtout la seule que parlent **toutes** les marques de routeurs et de pare-feu. OpenVPN et WireGuard sont d'excellents outils, mais allez donc convaincre un Cisco, un Huawei et un FortiGate de les parler ensemble. Nous comparerons tout ce petit monde au chapitre 5.
:::

### Ce qu'un tunnel ne fera pas

Soyons honnêtes avant d'aller plus loin, cela vous évitera de promettre la lune à Maëlle Tréval. Un tunnel IPsec, même parfait :

- **ne protège pas les extrémités.** Si l'espion est installé *dans* le PC de Solène, il lira les messages avant qu'ils ne soient chiffrés, tranquillement ;
- **ne cache pas que l'on se parle.** `ECOUTE` ne lira plus rien, mais verra toujours que Tréval et Brézac s'échangent beaucoup de paquets, à quelle heure, et de quelle taille. Parfois, c'est déjà une information ;
- **ne remplace pas un pare-feu.** Relier deux réseaux, c'est aussi relier leurs problèmes. Si Kermaric attrape un virus, le tunnel le transportera à Tréval, soigneusement chiffré ;
- **ne vaut que ce que vaut sa clé.** Le meilleur chiffrement du monde, ouvert par le mot de passe `moulin`, s'ouvre au premier essai. Nous le ferons pour de vrai au chapitre 4.

### Exercice

Vous êtes toujours l'espion, et votre commanditaire est exigeant. Il ne veut pas seulement les contenus, il veut un **rapport**. À partir de `lundi.pcap`, et de rien d'autre, répondez :

1. quels fichiers ont été déposés dans le casier, et lesquels en ont été retirés ?
2. depuis quelle adresse ? Et cette adresse est-elle celle du portable de Yannick ?

Un indice : en FTP, déposer un fichier se dit `STOR` (*store*), et le retirer se dit `RETR` (*retrieve*).

#### Correction

```console
root@ecoute:~# tcpdump -n -r lundi.pcap 'tcp port 21' | grep -E 'STOR|RETR'
reading from file lundi.pcap, link-type EN10MB (Ethernet), snapshot length 262144
07:31:20.000265 IP 203.0.113.6.50432 > 203.0.113.22.21: Flags [P.], seq 52:71, ack 203, win 511, options [nop,nop,TS val 80000 ecr 80000], length 19: FTP: STOR commande.txt
07:31:40.000464 IP 203.0.113.6.50324 > 203.0.113.22.21: Flags [P.], seq 87:122, ack 212, win 511, options [nop,nop,TS val 100000 ecr 100000], length 35: FTP: RETR recette-farine-de-treval.txt
```

**1.** Un dépôt, `commande.txt`, et un retrait, `recette-farine-de-treval.txt`. L'espion connaît même le nom des fichiers. (Un conseil au passage : ne donnez jamais à un fichier secret un nom qui crie « je suis le fichier secret ».)

**2.** Chaque ligne se lit `source > destination`, avec le port collé à la fin de l'adresse. La source est `203.0.113.6`… alors que le portable de Yannick porte l'adresse `192.168.1.21`. Que s'est-il passé ? C'est la box de l'hôtel. Elle remplace l'adresse privée de tous ses clients par la sienne, la seule qui ait un sens sur Internet : c'est la **traduction d'adresses**, ou **NAT**. Vue de l'extérieur, la clientèle entière de l'hôtel n'a qu'une seule adresse.

Gardez ce détail dans un coin de votre tête. Le NAT est le meilleur ennemi d'IPsec, et il nous donnera du fil à retordre dans la partie 3.

::: summary
- Un paquet IP ordinaire est une **carte postale** : tous ceux qui le transportent peuvent le lire, et `traceroute` ne montre pas tous ceux qui le transportent.
- `tcpdump -i eth0 -n -w fichier` enregistre ce qui passe, `tcpdump -n -r fichier` le relit.
- Avec un protocole en clair comme **FTP**, l'espion obtient les fichiers, leur nom, et le mot de passe.
- Quatre dangers (lire, modifier, usurper, rejouer), quatre promesses : **confidentialité**, **intégrité**, **authenticité**, **protection contre le rejeu**.
- HTTPS et SSH protègent **une application** ; **IPsec** protège **tout le trafic IP** entre deux points, sans que les applications le sachent.
- Un **VPN** transporte aussi des adresses privées, qu'Internet ne sait pas livrer.
- Un tunnel ne protège ni les extrémités, ni le fait que l'on se parle, ni d'une mauvaise clé.
:::
