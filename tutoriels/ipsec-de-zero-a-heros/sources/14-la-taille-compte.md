## La taille compte

Un lundi, Kermaric appelle. « Le site des commandes marche très bien. Mais le catalogue, impossible de l'ouvrir. La page reste blanche. » Vous vérifiez : le tunnel est monté, les `ping` passent, la page d'accueil s'affiche. Seuls les **gros** documents ne viennent pas.

Bienvenue dans la panne la plus sournoise d'IPsec. Elle ne parle ni de clé, ni d'algorithme. Elle parle de centimètres : le paquet est trop grand pour la porte.

### Une histoire d'enveloppes

Sur un lien Ethernet, un paquet IP fait au plus 1 500 octets. C'est la **MTU** (*Maximum Transmission Unit*). Or mettre une lettre dans une enveloppe, l'enveloppe dans un sac et le sac dans une boîte prend de la place. Combien ?

{{step:ch14-ecoute}}

{{step:ch14-ping-84}}

`56(84) bytes` : un `ping` ordinaire, 84 octets, en-têtes compris. Sur Internet :

{{step:ch14-ping-156}}

**156** octets. Presque le double ! Faisons les comptes, à la manière du chapitre 5 :

| Morceau | Octets |
|---|---|
| Nouvel en-tête IP | 20 |
| En-tête ESP : SPI et séquence | 8 |
| Vecteur d'initialisation (AES-CBC) | 16 |
| **Le paquet d'origine** | **84** |
| Remplissage, pour tomber sur un multiple de 16 | 10 |
| Longueur du remplissage, type du contenu | 2 |
| Sceau HMAC-SHA-256, tronqué | 16 |
| **Total** | **156** |

<figure><img src="figures/taille-esp.svg" alt="Le même ping, avant et après la passerelle."/><figcaption>Le même ping, avant et après la passerelle.</figcaption></figure>

Ce surpoids, une soixantaine d'octets, est à peu près constant. Pour un petit paquet, c'est énorme ; pour un gros, c'est 4 %.

### Le plus gros paquet possible

Prenons le problème à l'envers. Il faut que l'ensemble tienne dans 1 500 octets. On retire l'en-tête IP (20), l'en-tête ESP (8), le vecteur (16) et le sceau (16) : il reste 1 440 octets à chiffrer, qui est justement un multiple de 16. On enlève les deux octets de fin : **1 438**.

Cela ne vous rappelle rien ? `plaintext mtu 1438` : le chiffre que `show crypto ipsec sa` affiche depuis le chapitre 6. Vérifions-le. `-M do` interdit de découper le paquet en route, et `-s` donne la taille des données (ajoutez 28 pour les en-têtes) :

{{step:ch14-limite}}

1 410 + 28 = **1 438** : il passe. Un seul octet de plus, et la passerelle refuse, en expliquant pourquoi : *Frag needed and DF set (mtu = 1438)*. « Il faudrait le découper, mais tu me l'as interdit. Ma limite est 1 438. »

Sous Windows, les options sont `-f` et `-l` :

{{step:ch14-limite-windows}}

Et vers Tréval, dont le tunnel utilise GCM :

{{step:ch14-limite-gcm}}

**1 446** : huit octets de mieux, la promesse du chapitre 9.

### Mesurer sans rien savoir

Le calcul est joli, mais il suppose que l'on connaisse la recette, et que rien d'autre ne mange des octets en chemin : un accès par fibre qui en retient huit, un second tunnel dont personne ne vous a parlé. Dans la vraie vie, on mesure. Et l'on ne mesure pas en essayant 1 500 valeurs : on joue au « plus grand, plus petit ».

La méthode tient en trois phrases. On part d'une taille qui passe à coup sûr, 1 300, et d'une qui ne passera pas, 1 472, le maximum d'un lien ordinaire. On essaie le milieu. Selon la réponse, on garde la moitié du haut ou celle du bas, et l'on recommence :

{{step:ch14-tatonner}}

(`ip route flush cache` commence par faire oublier au poste ce qu'il vient d'apprendre ; sans cela, il refuserait de lui-même, et vous mesureriez sa mémoire.)

Dix essais, et la réponse est exacte à l'octet près : 1 410 passe, 1 411 non. Ajoutez 28, et vous avez la MTU du tunnel, sans avoir rien demandé à personne, ni à la passerelle, ni à l'opérateur. Cette mesure a une valeur particulière quand elle **contredit** le calcul. Si vous attendiez 1 410 et que vous trouvez 1 394, il manque seize octets : quelqu'un, sur le chemin, prend de la place. Huit suffisent, car AES-CBC ne travaille que par blocs de seize, et tout bloc entamé est perdu. Or huit octets, c'est justement ce que retient le PPPoE d'un accès par fibre ou ADSL, et ce que coûte l'encapsulation dans UDP 4500 pour traverser un NAT.

::: info
Mesurez toujours **dans les deux sens**. Les deux directions n'empruntent pas forcément le même chemin, ni la même recette. Et partez d'un **poste**, pas de la passerelle : celle-ci connaît son propre tunnel et triche sans le vouloir.
:::

### Comment tout cela marche tout seul

::: question
Mes navigateurs n'ont jamais entendu parler de 1 438. Comment font-ils ?
:::

Ils apprennent. Par défaut, un poste envoie ses paquets TCP avec un drapeau **DF** (*Don't Fragment*, « ne pas découper »). Si une passerelle, en chemin, ne peut pas les faire passer, elle répond par ce message ICMP que vous venez de voir, avec la bonne taille. Le poste en prend note et recommence plus petit. C'est la **découverte de la MTU du chemin** (*Path MTU Discovery*). La note se lit :

{{step:ch14-memoire}}

`mtu 1438`, avec une date de péremption. Le poste d'Ancelin s'en souvient, et n'enverra plus rien de trop gros vers Kermaric.

Essayons avec un vrai fichier. Sur le serveur de Tréval, un catalogue de 20 000 octets :

{{step:ch14-catalogue}}

{{step:ch14-catalogue-ok}}

`200`, 20 000 octets. L'apprentissage s'est fait en une fraction de seconde, sans que personne ne s'en rende compte. Recommençons, en le prenant sur le fait. Sur le serveur, on efface la mémoire et l'on n'écoute que l'ICMP :

{{step:ch14-icmp-ecoute}}

{{step:ch14-icmp-catalogue}}

{{step:ch14-icmp-lecture}}

Un message. **Un seul**, de 36 octets, pour un fichier de 20 000. Lisez qui parle : `10.10.0.1`, le FortiGate de Tréval, l'adresse *intérieure* de la passerelle. Il ne vient ni d'Internet, ni de l'autre bout : c'est la porte de la maison elle-même qui dit que le colis est trop large. Et il cite la mesure à respecter, 1 446. Tout repose sur ces 36 octets.

### Le trou noir

Puis Gaspard a lu, sur un forum, que « l'ICMP, c'est dangereux ». Il a protégé le serveur :

{{step:ch14-coulisses}}

Le lundi matin, à Kermaric :

{{step:ch14-trou-noir}}

La page d'accueil arrive. Le catalogue : `000`, zéro octet.

Que se passe-t-il ? Le serveur envoie un gros paquet. La passerelle de Tréval répond « trop grand, 1 446 maximum ». Mais le message ICMP est **jeté** par le filtre de Gaspard. Le serveur, sans nouvelles, renvoie le même gros paquet. Encore. Et encore. Jusqu'à ce que quelqu'un se lasse. Les petits paquets, eux, passent toujours : la connexion s'ouvre, la page d'accueil s'affiche, les `ping` répondent, et l'administrateur jure que « le réseau va très bien ».

<figure><img src="figures/trou-noir-mtu.svg" alt="Le message qui aurait tout arrangé n'arrive jamais."/><figcaption>Le message qui aurait tout arrangé n'arrive jamais.</figcaption></figure>

::: remember
Petit : ça passe. Gros : ça se fige. Si vous lisez un jour « la page se charge à moitié », « le partage de fichiers s'ouvre mais la copie se bloque », « le bureau à distance reste noir », pensez **MTU** avant toute autre chose. La preuve se fait en deux `ping` : un petit, puis un gros avec DF.
:::

### L'autopsie

Une panne muette se comprend en écoutant. Mettons-nous sur le serveur, et redemandons le catalogue :

{{step:ch14-autopsie-ecoute}}

{{step:ch14-autopsie-catalogue}}

{{step:ch14-autopsie}}

Regardez les heures. Toujours le même morceau, `seq 1:1449`, le tout premier du fichier : envoyé, puis renvoyé après 0,2 seconde, 0,4, 0,8, 1,6… TCP double son attente à chaque fois, poliment, comme quelqu'un qui frappe à une porte de plus en plus rarement. En cinq secondes, le navigateur a renoncé. Sans cette limite, il aurait tourné pendant des minutes : la fameuse page blanche.

La dernière ligne est l'arme du crime. Le compteur `pkts` de la règle `DROP` : voilà combien de fois la passerelle a donné la bonne réponse, et combien de fois on l'a jetée sans la lire.

::: info
Notez que `tcpdump` voit arriver un paquet **avant** qu'`iptables` ne le jette. Un message ICMP visible dans une capture n'est donc pas la preuve que le serveur l'a entendu. Quand les deux se contredisent, ce sont les compteurs du filtre qu'il faut croire.
:::

### Le remède : MSS

La bonne réponse est de ne pas jeter les messages `fragmentation-needed`. Mais le filtre fautif peut être chez un client, chez un opérateur, quelque part où vous n'avez pas la main. Il existe une parade, qui ne dépend de personne.

Quand deux machines ouvrent une connexion TCP, chacune annonce la taille du plus gros morceau qu'elle accepte : c'est le **MSS** (*Maximum Segment Size*), d'ordinaire 1 460, soit 1 500 moins deux en-têtes de 20. Votre passerelle voit passer cette annonce. Il lui suffit de la **corriger au vol** :

{{step:ch14-mss}}

::: question
Pourquoi 1 360 ?
:::

Le maximum théorique serait 1 438 − 40 = 1 398. On prend de la marge pour les surprises : un NAT en chemin ajoute 8 octets, un lien d'opérateur en mange 8 autres, un tunnel dans un tunnel davantage. 1 360 est la valeur prudente, celle que tout le monde utilise ; les 38 octets perdus ne manqueront à personne.

Écoutons l'annonce, telle que le serveur la reçoit :

{{step:ch14-mss-ecoute}}

{{step:ch14-mss-ok}}

{{step:ch14-mss-syn}}

Le catalogue est là, 20 000 octets, **sans avoir touché au filtre de Gaspard**. Dans la capture, le premier paquet, celui de Kermaric, annonce `mss 1360`. Le poste avait écrit 1 460 ; le routeur a corrigé. Le serveur croit parler à une machine qui n'aime que les petits morceaux, et n'envoie plus jamais rien de trop gros.

La même chose à Ancelin :

{{step:ch14-mss-huawei}}

::: question
Le poste de Kermaric annonce, d'accord. Mais le serveur annonce aussi ! Faut-il corriger de l'autre côté ?
:::

Bonne question. Chaque côté dit ce qu'il est capable de **recevoir** : le `SYN` limite donc les paquets qui vont vers le poste, et le `SYN, ACK` ceux qui vont vers le serveur. Si l'on n'en corrige qu'un, les téléchargements marchent et les **envois** se bloquent. Écoutons, sur le poste d'Ancelin cette fois :

{{step:ch14-mss-deux-cotes}}

Le poste envoie `mss 1460` ; il reçoit du serveur `mss 1360`, alors que celui-ci avait écrit 1 460 lui aussi. Le Huawei corrige **les deux annonces**, celle qui sort et celle qui rentre. Une seule passerelle réglée suffit pour les deux sens ; on règle pourtant les deux bouts, pour le jour où l'un des équipements sera remplacé.

Sur un FortiGate, cela se règle politique par politique, un mot pour chaque sens. Prenons 1 300, pour le reconnaître entre mille :

{{step:ch14-mss-fgt}}

{{step:ch14-mss-fgt-vue}}

`mss 1300`. Deux passerelles ont corrigé la même annonce l'une après l'autre, et la plus **petite** valeur a gagné : on ne remonte jamais une taille, on ne fait que la baisser. Le Huawei suffit ici ; on retire celle du FortiGate :

{{step:ch14-mss-fgt-retour}}

::: warning
Cette parade ne vaut que pour **TCP**. Un gros paquet UDP, une visioconférence, un autre tunnel, devront toujours compter sur l'ICMP ou sur la fragmentation. Raison de plus pour réparer la vraie cause.
:::

Ce que nous faisons, en rendant au serveur ses messages ICMP :

{{step:ch14-iptables}}

### Et la fragmentation ?

Reste le cas du paquet qui n'a **pas** le drapeau DF : la passerelle a le droit de le découper. Trois `ping` pour comparer, un avec DF, un sans, et un beaucoup trop gros, sans DF :

{{step:ch14-df-ecoute}}

{{step:ch14-df}}

{{step:ch14-df-lecture}}

Les trois ont reçu leur réponse. Les deux premiers font la même taille, mais pas le même drapeau : `[DF]`, puis `[none]`. La passerelle **recopie** sur l'enveloppe extérieure le drapeau de la lettre. C'est important : un routeur d'Internet, qui ne voit que l'enveloppe, respectera ainsi la volonté de l'expéditeur.

Le troisième est parti en **deux** paquets, 1 500 et 476 octets. Regardez leurs numéros : deux `seq` différents. Ce ne sont pas deux morceaux d'une même enveloppe, mais deux enveloppes complètes, chacune avec son sceau. Le routeur a découpé **avant** de chiffrer. Il aurait pu faire l'inverse, et l'autre passerelle aurait alors dû recoller les morceaux avant de vérifier quoi que ce soit : un travail lent, et une aubaine pour qui voudrait l'épuiser.

Cela fonctionne, donc, et c'est tout de même à éviter : deux paquets au lieu d'un, deux enveloppes, deux sceaux ; et si l'un des deux se perd, tout est à refaire. Beaucoup d'opérateurs et de pare-feu traitent d'ailleurs les fragments avec méfiance. Un réseau bien réglé n'en produit presque pas.

### Exercice : la calculette

*Sans terminal.*

1. Combien d'octets fait sur Internet un paquet de 40 octets (un simple accusé de réception TCP), en AES-CBC-256 avec HMAC-SHA-256 ?
2. Et en AES-GCM ? (Vecteur de 8 octets, sceau de 16, remplissage à un multiple de **4**.)
3. Un opérateur n'offre que 1 492 octets. Quel est le plus gros paquet que peut transporter le tunnel en AES-CBC ? Le réglage à 1 360 suffit-il ?
4. Un utilisateur **télécharge** très bien des fichiers à travers le tunnel, mais n'arrive pas à en **envoyer**. Quelle annonce manque-t-il de corriger ?

#### Correction

**1.** À chiffrer : 40 + 2 = 42, arrondi à 48 (multiple de 16). Total : 20 + 8 + 16 + 48 + 16 = **108** octets.

**2.** 40 + 2 = 42, arrondi à 44. Total : 20 + 8 + 8 + 44 + 16 = **96** octets.

**3.** 1 492 − 20 − 8 − 16 − 16 = 1 432, ramené au multiple de 16 inférieur : 1 424. Moins 2 : **1 422**. Le MSS maximal est donc 1 422 − 40 = 1 382 : 1 360 passe encore. Voilà à quoi sert une marge.

**4.** Les envois vont vers le serveur : c'est donc l'annonce **du serveur**, dans le `SYN, ACK`, qui n'a pas été corrigée. Ou bien un filtre jette l'ICMP du côté du poste, et non du serveur.

::: summary
- ESP ajoute une soixantaine d'octets : un `ping` de 84 en fait **156** sur Internet.
- Le plus gros paquet possible dans le tunnel : **1 438** octets en AES-CBC et SHA-256, **1 446** en AES-GCM.
- `ping -M do -s 1410` (Linux) et `ping -f -l 1410` (Windows) mesurent la limite.
- Sans rien connaître du chemin, dix `ping` suffisent, en coupant l'intervalle en deux à chaque fois.
- La découverte de la MTU repose sur un message ICMP. Le filtrer crée un **trou noir** : les petits paquets passent, les gros se figent.
- La parade : `ip tcp adjust-mss 1360` (Cisco), `tcp adjust-mss 1360` (Huawei), `tcp-mss-sender` et `tcp-mss-receiver` (FortiGate). Les **deux** annonces doivent être corrigées, `SYN` et `SYN, ACK`.
- La passerelle recopie le drapeau **DF** sur l'enveloppe ; sans lui, elle découpe.
- L'ICMP n'est pas un ennemi. Certains messages sont indispensables.
:::
