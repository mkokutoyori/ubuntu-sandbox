# Partie 3 : Les nomades et les certificats {.part}

::: part-intro
Jusqu'ici, nos tunnels reliaient des **bâtiments**. Un moulin ne se déplace pas, il a une adresse fixe, et l'on connaît la personne qui tient l'autre bout. Dans cette partie, nous relions des **gens**. Yannick et Solène dorment à l'hôtel, changent de réseau tous les soirs, et se cachent sans le vouloir derrière une box que personne aux Moulins n'administre. Il va falloir faire passer IPsec par cette box, puis remplacer nos clés pré-partagées par quelque chose de plus sérieux : des certificats. À la fin de la partie, les deux commerciaux travailleront depuis la même chambre d'hôtel comme s'ils étaient à Tréval, et le casier public du premier chapitre pourra enfin fermer.
:::

## Traverser la box de l'hôtel

Yannick est à l'hôtel, un verre de cidre à la main. Il a lu les quinze premiers chapitres, il est convaincu, et il pose la question qui fâche : « Et moi, je me connecte quand ? »

La réponse semble facile. Son portable est sous Linux, vous savez configurer strongSwan, vous savez configurer le FortiGate. On copie, on colle, on change trois adresses. Sauf qu'entre Yannick et Tréval, il y a une petite boîte en plastique, posée sur le comptoir de la réception, entre les clés et les prospectus de l'écomusée. Et cette boîte **modifie les paquets**.

Or tout ce que nous avons construit depuis le début du livre n'a qu'un but : que personne ne puisse modifier un paquet en chemin.

Vous voyez le problème.

### Ce que fait la box

Commençons par regarder la bête travailler. La box de l'hôtel a une seule adresse publique, `203.0.113.6`, et derrière elle tout un hôtel. Pour s'en sortir, elle pratique la **traduction d'adresses**, le **NAT** : à chaque paquet qui sort, elle remplace l'adresse privée de l'expéditeur par la sienne, et elle note dans un carnet à qui elle devra rendre la réponse.

Le carnet est vide, personne n'est encore levé :

{{step:ch16-boite}}

Yannick envoie un `ping` au pare-feu de Tréval :

{{step:ch16-traduit}}

{{step:ch16-traduit-table}}

Une ligne est apparue. Lisez-la de droite à gauche, comme la box : « quand une réponse arrive de `203.0.113.2` pour moi, `203.0.113.6`, avec le numéro que voici, elle est pour `192.168.1.21` ». C'est tout le secret du NAT : un carnet, et un **numéro** pour distinguer les clients entre eux.

::: question
Un numéro ? Quel numéro ? Une adresse suffit, non ?
:::

Non, justement. Imaginez que Yannick et Solène appellent Tréval en même temps. Vues de Tréval, les deux conversations viennent de la même adresse, celle de la box. Quand la réponse revient, il faut bien un indice pour savoir à qui la donner. En TCP et en UDP, cet indice est le **port** : la box en attribue un différent à chaque conversation. Pour un `ping`, c'est l'identifiant ICMP.

C'est exactement le métier du concierge de l'hôtel. Le courrier arrive à l'adresse de l'hôtel, et sur l'enveloppe il y a un numéro de chambre. Sans le numéro de chambre, le concierge reste avec la lettre à la main.

### Le jour où l'enveloppe n'a pas de numéro

Reprenons un paquet ESP, celui que vous avez fabriqué à la main au chapitre 5. Un en-tête IP, un SPI, un numéro de séquence, et du charabia scellé. Cherchez le port.

Il n'y en a pas. ESP n'est ni TCP ni UDP : c'est un protocole à part entière, le numéro 50, posé directement sur IP. Les ports existent bien, mais ils sont **dans** le paquet d'origine, donc chiffrés. La box ne peut ni les lire, ni les changer. Voici notre concierge avec une enveloppe sans numéro de chambre.

::: info
AH, le cousin que nous avons laissé de côté au chapitre 5, est encore plus malheureux : son sceau couvre l'en-tête IP, adresses comprises. Dès que la box change l'adresse de l'expéditeur, le sceau est faux et le paquet est jeté à l'arrivée. AH et le NAT sont incompatibles par construction, et il n'existe aucun remède. C'est l'une des raisons pour lesquelles plus personne ne l'utilise.
:::

Je pourrais vous demander de me croire. Mais ce n'est pas le genre de la maison : montons un tunnel qui **ignore** le problème, et regardons-le échouer.

### Un tunnel d'essai

Côté Tréval, nous avons besoin d'une nouveauté. Toutes nos phases 1 avaient un `remote-gw`, l'adresse du correspondant. Yannick n'en a pas : ce soir l'hôtel, demain un autre. Le FortiGate propose pour cela un type de tunnel **dynamique** (`set type dynamic`), que l'on appelle aussi *dial-up*, en souvenir de l'époque où les nomades se connectaient par le téléphone. Il ne compose jamais le numéro de personne : il attend qu'on l'appelle.

{{step:ch16-fgt-phase1}}

Trois choses méritent un arrêt :

- `mode-cfg enable`, avec une plage `ipv4-start-ip` – `ipv4-end-ip` : le FortiGate va **prêter une adresse** à chaque nomade. Son adresse d'hôtel, `192.168.1.21`, est la même que celle d'un million d'autres personnes dans le monde ; impossible de s'en servir chez nous. Il en recevra donc une de chez nous, prise dans `10.99.0.0/24` ;
- `net-device disable` : une seule interface de tunnel pour tous les nomades, au lieu d'une par personne ;
- `nattraversal disable` : c'est notre sabotage volontaire. Par défaut, cette option est activée ; nous l'éteignons pour voir à quoi elle sert.

La phase 2 et deux politiques, une par sens :

{{step:ch16-fgt-suite}}

Vous remarquerez qu'il n'y a pas de `src-subnet` : quand le correspondant est dynamique, on laisse le sélecteur ouvert, et l'adresse prêtée s'y inscrira d'elle-même. Pas de route non plus ! Le FortiGate en ajoutera une à chaque arrivée, et la retirera à chaque départ.

Du côté de Yannick, une vieille connaissance :

{{step:ch16-installer}}

{{step:ch16-configurer}}

Le fichier ressemble à celui de Brézac, à deux lignes près. `left=%defaultroute` signifie « mon adresse, quelle qu'elle soit ce soir » ; `leftsourceip=%config` signifie « et je demande qu'on m'en prête une ».

### Tout va bien, donc rien ne marche

`ECOUTE` tend l'oreille, comme toujours sur le trajet entre l'hôtel et le siège.

{{step:ch16-sans-ecoute}}

{{step:ch16-sans-monter}}

*Established successfully* ! L'adresse `10.99.0.10` est prêtée, la CHILD_SA est installée. Yannick lève son verre, ouvre l'application de commandes…

{{step:ch16-sans-ping}}

… et repose son verre.

::: question
Le tunnel est monté, et rien ne passe. On a déjà vu cela dix fois. C'est la route ? La politique ?
:::

C'est le réflexe que je vous ai donné, et il est bon. Mais cette fois, regardez d'abord le fil :

{{step:ch16-sans-lecture}}

Tout est là. Les quatre messages d'IKEv2 sont passés : IKE voyage dans UDP, il a des ports, la box sait faire. Ensuite viennent les paquets `ESP`, et ils vont **dans les deux sens**. Tréval a donc reçu la question, l'a déchiffrée, et a envoyé la réponse à `203.0.113.6`. La réponse est arrivée à l'hôtel… et n'est jamais montée dans la chambre.

Vu du portable de Yannick, cela donne :

{{step:ch16-sans-compteurs}}

`0 bytes_i`, `252 bytes_o` : trois paquets sortis, aucun rentré. Et dans le carnet de la box :

{{step:ch16-sans-table}}

La dernière ligne est touchante. La box a vu passer un protocole `50`, elle l'a noté de son mieux, avec un port inventé. Mais la réponse, elle, ne porte aucun port, donc rien qui corresponde à ce qu'elle a écrit. Elle la jette.

::: info
Certaines box ont un bricolage pour ce cas, le *VPN passthrough* : elles laissent passer l'ESP de **un** client, en supposant que toutes les réponses sont pour lui. Cela marche jusqu'à ce qu'une deuxième personne de l'hôtel ouvre son VPN. Deux commerciaux dans le même hôtel, vous m'avez compris. Ne comptez jamais dessus.
:::

### L'idée : glisser ESP dans une enveloppe UDP

La solution tient en une phrase, et elle est d'une simplicité désarmante : puisque la box a besoin d'un port, **donnons-lui un port**. On prend le paquet ESP, on le met dans un paquet UDP, et on envoie le tout. La box voit de l'UDP, elle connaît, elle traduit, elle note. À l'arrivée, on ouvre l'enveloppe UDP et on retrouve l'ESP intact.

<figure><img src="figures/nat-t.svg" alt="Avec NAT-T, l'ESP voyage dans un paquet UDP, sur le port 4500 : la box a enfin un numéro à noter"/><figcaption>Avec NAT-T, l'ESP voyage dans un paquet UDP, sur le port 4500 : la box a enfin un numéro à noter</figcaption></figure>

Cela s'appelle **NAT-T**, pour *NAT Traversal*, la traversée du NAT. La RFC 3948 décrit l'enveloppe ; le port choisi est le **4500**. Retenez-le : UDP **500** pour commencer à négocier, UDP **4500** dès que l'on a découvert un NAT sur le chemin.

::: question
Dès que l'on a *découvert* ? Mais comment fait-on ? La box ne se présente pas, elle change l'adresse en silence.
:::

Belle question, et la réponse est une des plus jolies ruses d'IKE. Au premier message, chaque côté écrit **à l'intérieur** une empreinte de ce qu'il croit être l'adresse et le port de l'expéditeur, et une autre pour le destinataire. À la réception, l'autre côté calcule les mêmes empreintes, mais avec les adresses qu'il lit **à l'extérieur**, sur l'enveloppe.

- Les empreintes sont égales ? Personne n'a touché au paquet. On reste sur le port 500, et ESP voyage tout nu.
- Elles diffèrent ? Quelqu'un, en chemin, a changé l'adresse. Il y a un NAT, et l'on sait même de quel côté il se trouve.

C'étaient les deux `pay20` du chapitre 7, et les deux `nat_detection` du chapitre 8. Je vous avais promis qu'ils auraient leur heure de gloire.

### On recommence, avec la bonne enveloppe

Yannick raccroche, et Tréval retrouve la raison :

{{step:ch16-avec-fermer}}

{{step:ch16-avec-natt}}

{{step:ch16-avec-ecoute}}

{{step:ch16-avec-monter}}

Trois réponses sur trois. Buvez, Yannick. Et comparons les deux captures :

{{step:ch16-avec-lecture}}

Les deux premiers messages sont toujours sur le port 500 : au moment de les écrire, personne ne sait encore qu'il y a un NAT. Puis, au troisième, **les deux côtés déménagent ensemble** vers le port 4500, et n'en bougeront plus.

Sur ce port 4500 cohabitent désormais deux sortes de paquets, et `tcpdump` les distingue :

- `NONESP-encap: isakmp` : un message IKE. Il commence par quatre octets à zéro, le **marqueur non-ESP** (*non-ESP marker*) ;
- `UDP-encap: ESP(…)` : un paquet ESP. Il commence par son SPI, et un SPI ne vaut jamais zéro.

Quatre octets, et l'on sait à qui l'on parle. Du beau travail d'ingénieur. Quant à la dernière ligne, `isakmp-nat-keep-alive`, gardez-la dans un coin de votre tête, nous y venons.

Les fameuses empreintes, dans les deux messages du port 500 :

{{step:ch16-avec-empreintes}}

Et le carnet de la box, qui a retrouvé le sourire :

{{step:ch16-avec-table}}

`203.0.113.6:4500` d'un côté, `192.168.1.21:4500` de l'autre. La box ne sait pas qu'elle transporte un tunnel. Elle croit porter de l'UDP ordinaire, et c'est très bien ainsi.

À Tréval, la passerelle sait parfaitement où elle en est :

{{step:ch16-avec-passerelle}}

Trois informations dans cet écran. Le nom, `VPN-ESSAI_0` : le tunnel dynamique donne naissance à une copie numérotée par client. L'adresse `203.0.113.6:4500` : c'est la box que Tréval voit, avec son port. Et l'adresse prêtée, `10.99.0.10`.

### Combien coûte l'enveloppe ?

Un en-tête UDP fait **8 octets**. Vérifions, vous connaissez la chanson :

{{step:ch16-avec-taille}}

**164** octets, là où le même `ping` en faisait 156 au chapitre 14. Huit de plus, au compte juste.

Ce n'est pas grand-chose, mais souvenez-vous du calcul du plus gros paquet possible : la place disponible diminue d'autant. Pour un nomade, on tombe à **1 422** octets en AES-CBC avec SHA-256, parce que le chiffrement travaille par blocs de 16. Notre `adjust-mss 1360` du chapitre 14, avec sa marge « pour les surprises », prenait déjà cette surprise-là en compte.

### Le silence, ennemi du nomade

Maintenant que tout marche, faisons quelque chose de très banal : rien. Yannick va dîner. Son portable reste ouvert, le tunnel aussi, et plus un paquet ne circule.

::: question
Et alors ? Une SA vit une heure. Il n'est parti que vingt minutes.
:::

La SA, oui. Mais elle n'est pas seule sur le chemin. Rappelez-vous le **carnet** de la box : pour ne pas le remplir à l'infini, elle efface les lignes qui ne servent plus. En TCP, elle attend la fin de la conversation. En UDP, il n'y a ni début ni fin ; elle efface donc au bout d'un certain temps de silence. Cinq minutes chez Cisco par défaut, souvent beaucoup moins sur les box de grande série : trente secondes, une minute.

Mettons celle de l'hôtel à une minute :

{{step:ch16-silence-boite}}

Et, pour les besoins de la démonstration, empêchons strongSwan de se défendre. Il a un réglage pour cela, que nous découvrons en le désactivant :

{{step:ch16-silence-client}}

Le support de Tréval a besoin de joindre le portable de Yannick, pour y installer une mise à jour. Tout de suite après la connexion, aucun problème :

{{step:ch16-silence-avant}}

Attendez une minute et demie, le temps du plat de résistance, et recommencez :

{{step:ch16-silence-apres}}

{{step:ch16-silence-table}}

Le carnet est vide. Un paquet arrive de Tréval pour `203.0.113.6`, port 4500, et la box ne se souvient plus de personne. Les deux extrémités du tunnel sont en parfaite santé, elles ont les bonnes clés, et elles ne peuvent plus se parler : c'est encore un trou noir, le troisième du livre, et cette fois le coupable est au milieu.

::: info
Remarquez l'asymétrie. Si c'est **Yannick** qui parle le premier, tout repart : son paquet sort, la box ouvre une nouvelle ligne, et la réponse la suit. C'est le trafic venant du siège qui est perdu. D'où ce symptôme célèbre au support : « Je n'arrive jamais à prendre la main sur son poste, sauf quand il est en train de s'en servir. »
:::

### Un octet pour dire « je suis là »

Le remède est d'une modestie admirable. Quand il se sait derrière un NAT, et qu'il n'a rien envoyé depuis un moment, le client envoie **un octet**. Un seul, toujours le même, `0xFF`, qui ne veut rien dire et n'attend aucune réponse. Tréval le jette sans même le regarder. Mais il est passé par la box, et la box a remis son compteur à zéro.

C'est le **maintien en vie du NAT** (*NAT keepalive*). strongSwan le fait toutes les 20 secondes, la valeur suggérée par la RFC 3948. Rendons-lui son réglage :

{{step:ch16-vivant-client}}

{{step:ch16-vivant-ecoute}}

Une minute et demie de silence, de nouveau, puis le support essaie :

{{step:ch16-vivant-apres}}

{{step:ch16-vivant-lecture}}

Toutes les vingt secondes, un petit paquet à sens unique. Vous entendez presque la box : « Ah oui, lui, il est encore là. » Le journal du portable tient le même décompte :

{{step:ch16-vivant-journal}}

::: warning
Ne confondez pas ce *keepalive* avec le **DPD** du chapitre 10. Le DPD demande « es-tu vivant ? » au **correspondant**, il est chiffré, et il attend une réponse. Le keepalive de NAT s'adresse en réalité à la **box**, il tient dans un octet en clair, et personne n'y répond. L'un surveille le tunnel, l'autre entretient le chemin. Un nomade a besoin des deux.
:::

### Ce qu'il faut demander au monde extérieur

Résumons ce qu'un nomade exige du réseau qui l'héberge :

| À laisser sortir | Pour |
|---|---|
| UDP **500** | ouvrir la négociation |
| UDP **4500** | tout le reste, dès qu'un NAT est détecté |
| Protocole **50** (ESP) | utile entre sites sans NAT ; inutile pour un nomade |

Deux ports UDP. C'est peu, et c'est parfois trop : certains réseaux d'invités n'autorisent que le Web, TCP 80 et 443. IPsec n'y passera pas, et aucun réglage de votre part n'y changera rien. On peut demander gentiment, changer de réseau, partager la connexion du téléphone, ou prévoir un VPN de secours qui se déguise en site Web. Mais il faut l'avoir prévu *avant* le lundi matin.

### Exercez-vous

L'hôtel a engagé un prestataire « spécialisé en sécurité ». Il est passé dans la nuit. Tapez sa contribution sur la box, sans la commenter :

{{step:ch16-exo-coulisses}}

Au réveil :

{{step:ch16-exo-panne}}

### Exercice : l'hôtel a fait des travaux

1. Avant de regarder quoi que ce soit : relisez le message d'erreur. Jusqu'où la négociation est-elle allée ? Quel port utilise-t-elle à ce moment-là ?
2. Prouvez-le avec `ECOUTE`, sans toucher à la box.
3. Un collègue propose : « Rouvrons le protocole ESP sur la box, c'est sûrement ça. » Que lui répondez-vous ?
4. Trouvez la ligne coupable, réparez, vérifiez.
5. Question subsidiaire : si l'hôtel avait bloqué UDP 500 et laissé 4500, qu'aurait dit strongSwan ?

#### Correction

**1.** « `retransmit … of request with message ID 1` ». Le message numéro **0**, `IKE_SA_INIT`, a donc reçu sa réponse. C'est le numéro **1**, `IKE_AUTH`, qui reste sans écho. Or c'est précisément à ce moment que l'on passe du port 500 au port 4500. Le diagnostic est presque fait, et nous n'avons encore rien tapé.

**2.** L'oreille, puis un essai, avec un `ping` pour vérifier que le chemin existe :

{{step:ch16-exo-ecoute}}

{{step:ch16-exo-essai}}

{{step:ch16-exo-lecture}}

Un `ping` qui passe, deux messages sur le port 500, et ensuite **rien** : les paquets du port 4500 n'ont jamais quitté l'hôtel. S'ils étaient sortis et restés sans réponse, nous les verrions ici. Le coupable est donc entre la chambre et `ECOUTE`.

**3.** Qu'il n'y a pas d'ESP nu dans cette histoire. Derrière un NAT, ESP voyage dans UDP 4500. Ouvrir le protocole 50 ne changerait rien : aucun paquet de ce genre n'est émis.

**4.** Le compteur accuse :

{{step:ch16-exo-coupable}}

On retire la liste. Et tant qu'à faire, on rend à la box son délai d'origine :

{{step:ch16-exo-reparer}}

{{step:ch16-exo-verifier}}

**5.** Il aurait répété le message numéro **0** : `retransmit 1 of request with message ID 0`, puis il aurait abandonné. Même famille de panne, un message plus tôt. Un seul chiffre dans une ligne de journal, et vous savez quel port réclamer à la réception.

### Une clé dans toutes les poches

Le tunnel d'essai marche. Pourquoi ne pas le garder ?

Parce que sa clé est **partagée**. Avec deux moulins, une clé pré-partagée est un secret entre deux passerelles, dans deux locaux fermés à clé. Avec des nomades, `Biscotte-Molle-1111` serait dans la configuration du portable de Yannick, dans celle de Solène, et bientôt dans celle de toute l'équipe commerciale. Et le jour où l'un de ces portables est oublié dans un train ?

- Il faut changer la clé, donc reconfigurer **tout le monde**, le même jour.
- En attendant, celui qui a ramassé le portable peut entrer. Pire : comme tout le monde a la même clé, il peut se faire passer pour **Tréval** auprès des autres.
- Et dans les journaux, tout le monde a le même visage. Qui s'est connecté à trois heures du matin ? « Quelqu'un qui connaît la clé. »

Un secret que tout le monde connaît porte un autre nom : une rumeur. Il nous faut autre chose, où chacun prouve **qui il est**, et où l'on peut mettre une seule personne dehors sans déranger les autres. Ce sera le sujet du prochain chapitre.

En attendant, on ne laisse pas traîner une porte d'essai :

{{step:ch16-ranger-client}}

{{step:ch16-ranger-fgt}}

::: summary
- Une box **traduit** les adresses et distingue ses clients par un **port**. ESP n'a pas de port : la réponse se perd.
- **NAT-T** met l'ESP dans un paquet **UDP 4500**. IKE commence sur 500, détecte le NAT grâce à deux empreintes, puis déménage sur 4500.
- Sur 4500, quatre octets à zéro annoncent IKE ; sinon, c'est un SPI.
- L'enveloppe coûte **8 octets** : pensez à la MTU et au MSS.
- La box oublie une conversation UDP silencieuse : le **keepalive de NAT**, un octet toutes les 20 secondes, l'en empêche. Il ne remplace pas le DPD.
- Un nomade a besoin d'UDP **500** et **4500** en sortie. ESP nu ne lui sert à rien.
- `message ID 0` sans réponse : le port 500. `message ID 1` sans réponse : le port 4500, ou l'authentification.
- Côté FortiGate, un nomade est un tunnel `type dynamic`, à qui l'on **prête une adresse** (`mode-cfg`).
- Une clé partagée par tous les nomades n'identifie personne et ne se retire à personne.
:::
