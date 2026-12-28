## Politiques ou routes ?

Vous avez dû le sentir en configurant Tréval : le FortiGate et le Cisco ne *pensent* pas un tunnel de la même façon. L'un parle de route et d'interface, l'autre de liste d'accès. Ce n'est pas une affaire de goût. Ce sont deux familles, et le jour où un tunnel « est monté mais rien ne passe », savoir à laquelle appartient votre équipement vous fait gagner une heure.

### Deux façons de décider

Un paquet arrive sur la passerelle, à destination de `10.30.0.10`. Doit-il entrer dans le tunnel ?

**Le VPN par politique** (*policy-based*). La passerelle consulte une **liste** : « ce qui va de tel réseau vers tel réseau, je le chiffre ». Le paquet part vers Internet par le chemin normal, et se fait attraper au passage, à la porte de sortie. C'est la crypto map de Cisco, et l'`ipsec policy` de Huawei.

**Le VPN par route** (*route-based*). Le tunnel est une **interface**, et une route y mène. Tout ce que la table de routage envoie dans cette interface est chiffré. C'est le FortiGate :

{{step:ch13-fgt-routes}}

`10.20.0.0/24 … VPN-KERMARIC`. Un tunnel dans une table de routage, entre deux routes ordinaires.

<figure><img src="figures/politique-ou-route.svg" alt="Le même paquet, deux façons de le conduire au tunnel."/><figcaption>Le même paquet, deux façons de le conduire au tunnel.</figcaption></figure>

::: question
Alors, lequel est le meilleur ?
:::

Sur le papier, le second. Une interface, cela se surveille, cela se filtre, cela se met dans un protocole de routage, cela se double d'une deuxième interface de secours. Avec une liste, il faut tout réécrire à chaque nouveau réseau. Mais la liste est plus ancienne, elle est partout, et elle suffit largement pour relier deux sites tranquilles.

::: info
Cisco et Huawei savent aussi faire du VPN par route, avec une **interface de tunnel virtuelle** (*VTI*, *Virtual Tunnel Interface*, chez Cisco). C'est même ce que l'on recommande aujourd'hui pour les nouvelles installations. Nous restons ici sur la crypto map, qui est ce que vous trouverez chez la plupart des gens.
:::

Les deux familles s'entendent parfaitement : Tréval, par route, parle à Kermaric, par politique, depuis le chapitre 8. Il suffit que les **sélecteurs** concordent.

### Un réseau de plus

À Kermaric, le silo a un nouvel automate, sur son propre réseau : `10.21.0.0/24`. Pour le laboratoire, une interface virtuelle du routeur en tiendra lieu :

{{step:ch13-silo}}

Ancelin veut le superviser. Le tunnel existe, il marche, essayons :

{{step:ch13-silo-absent}}

Rien. Le tunnel ne transporte pas « Kermaric » : il transporte **`10.20.0.0/24`**, et rien d'autre. Dans un VPN par politique, chaque réseau s'ajoute à la liste. Des deux côtés, et en miroir :

{{step:ch13-silo-acl}}

{{step:ch13-silo-huawei}}

{{step:ch13-silo-pings}}

Les deux passent. Regardez maintenant ce qui s'est construit :

{{step:ch13-silo-session}}

Avec Ancelin, **une** seule phase 1, et **deux** flux (`IPSEC FLOW`). À chaque ligne de la liste sa propre négociation de phase 2, ses propres clés, ses propres SPI :

{{step:ch13-silo-sa}}

Six SA, vues d'Ancelin : deux pour Tréval, et quatre pour Kermaric.

::: remember
**Une ligne de crypto ACL = une paire de SA.** Trois réseaux d'un côté et quatre de l'autre, cela fait douze lignes, et vingt-quatre SA. Si vous pouvez, prévoyez un plan d'adressage qui se résume : un seul `10.20.0.0/16` par site, et une seule ligne suffit pour toujours.
:::

Voilà aussi une panne classique expliquée : « le tunnel marche pour les bureaux mais pas pour l'atelier ». Une paire de SA est montée, l'autre non. Chaque ligne vit sa vie.

### Deux réseaux dans la même enveloppe

« Une ligne, une paire de SA » est la règle d'IKEv1, où chaque négociation de phase 2 ne sait nommer qu'**un** réseau de chaque côté. IKEv2 est plus généreux : ses charges utiles `TSi` et `TSr` (*Traffic Selector*, initiateur et répondeur) sont des **listes**. Une seule CHILD_SA peut donc transporter plusieurs réseaux. Sur le papier, c'est un progrès. Entre deux marques, c'est un piège, et nous allons tomber dedans.

Brezac ouvre un entrepôt, `10.41.0.0/24`. Pour le laboratoire, une interface fictive en tiendra lieu. Chez strongSwan, on ajoute le réseau derrière une virgule :

{{step:ch13-entrepot}}

Sur le FortiGate, pas de virgule : un réseau, une **phase 2**. On en crée donc une deuxième dans la même phase 1, avec sa route, et l'on allonge les deux politiques. Notez `append`, qui **ajoute** à une liste, quand `set` la remplacerait :

{{step:ch13-entrepot-fgt}}

{{step:ch13-entrepot-monter}}

`established successfully`. Tout va bien ? Relisez la ligne du dessus. Brezac a proposé deux réseaux, et la SA n'en porte **qu'un** : `TS 10.40.0.0/24 === 10.10.0.0/24`. L'entrepôt a disparu en route, sans un mot. Le FortiGate, lui, le compte :

{{step:ch13-entrepot-compte}}

`selectors(total,up): 2/1` : deux sélecteurs configurés, un seul debout. Voilà pourquoi cette ligne donne deux nombres. Un tunnel n'est pas « monté » ou « tombé » : **chaque sélecteur** l'est, pour son propre compte.

::: question
Mais pourquoi le FortiGate n'a-t-il pas simplement refusé ?
:::

Parce qu'IKEv2 autorise le répondeur à **rétrécir** (*narrowing*) ce qu'on lui propose. Brezac demande « `10.40` et `10.41` » ; le FortiGate cherche la première phase 2 qui convient, trouve celle qui dit `10.40`, et répond : « d'accord, pour celui-là ». L'initiateur accepte ce qu'on lui laisse. C'est courtois, c'est conforme à la norme, et c'est silencieux. Depuis l'entrepôt :

{{step:ch13-entrepot-sourd}}

Rien. Maintenant, le même chemin, mais commencé par Tréval :

{{step:ch13-entrepot-inverse}}

Cela passe ! Et l'entrepôt, à présent ?

{{step:ch13-entrepot-detail}}

`2/2`. Le FortiGate, quand c'est **lui** qui commence, sait très bien quelle phase 2 correspond à la destination ; il propose un seul réseau, que Brezac accepte puisqu'il figure dans sa liste. Le détail montre les deux `proxyid`, chacun avec son propre `sa=1`. Et vu de Brezac :

{{step:ch13-entrepot-status}}

Deux lignes à comparer. `ROUTED` : ce que Brezac **voudrait**, deux réseaux dans une enveloppe. `INSTALLED` : ce qu'il **a**, une enveloppe par réseau. Le `10.40` y figure même deux fois : c'est la trace de notre `ping` sourd, qui a redemandé les deux réseaux, et reçu une seconde fois le premier. Chaque essai manqué fabrique une SA inutile.

::: warning
« Le tunnel vers l'entrepôt marche, mais seulement si le siège s'en sert le premier. » Cette phrase absurde a une explication, et vous la tenez. Quand strongSwan parle à un FortiGate, à un Cisco en crypto map ou à toute machine qui range un réseau par SA, ne mettez **jamais** deux réseaux derrière une virgule : écrivez une `conn` par réseau.
:::

Il existe mieux encore : n'avoir qu'un seul réseau à nommer. `10.40.0.0/24` et `10.41.0.0/24` tiennent ensemble dans `10.40.0.0/15`, qui va de `10.40.0.0` à `10.41.255.255`. Supprimons la seconde phase 2, et élargissons la première :

{{step:ch13-resume-fgt}}

{{step:ch13-resume-brezac}}

{{step:ch13-resume-compte}}

Un sélecteur, debout, et l'entrepôt parle en premier sans difficulté. Une ligne au lieu de deux, et rien à toucher le jour où Brezac ouvrira un troisième bâtiment dans la même plage. Ce sont les **politiques** du FortiGate qui disent, réseau par réseau, qui a le droit de passer : le sélecteur décrit le tuyau, la politique décrit la circulation.

::: info
Certains poussent l'idée jusqu'au bout, avec `0.0.0.0/0` des deux côtés : un tuyau pour tout, et des routes pour choisir ce qu'on y met. C'est la manière habituelle entre deux équipements « par route ». Avec un équipement « par politique » en face, en revanche, cela revient à lui demander de chiffrer **tout** son trafic, y compris celui d'Internet. Il le fera.
:::

L'entrepôt de Brezac n'ouvrira qu'au printemps ; remettons les choses en place :

{{step:ch13-entrepot-retour-fgt}}

{{step:ch13-entrepot-retour-brezac}}

### Le tunnel n'est pas une passoire

Autre différence. Sur le Cisco, ce qui sort du tunnel entre dans le réseau sans autre formalité. Sur le FortiGate, cela arrive par une interface, donc une **politique** le juge. Le moulin d'Ancelin a-t-il besoin de *tout* faire sur le serveur de Tréval ? Non : commander de la farine, c'est tout.

{{step:ch13-fgt-http}}

{{step:ch13-fgt-filtre}}

Le site répond, le `ping` non. Le tunnel est en pleine santé ; c'est le pare-feu qui trie. Comme nous aimons bien nos `ping` pour dépanner, rendons-le :

{{step:ch13-fgt-ping}}

{{step:ch13-fgt-filtre-ok}}

::: warning
Chiffrer n'est pas filtrer. Un tunnel garantit que personne n'écoute **sur le chemin** ; il ne dit rien de ce qu'il transporte. Un poste infecté à Ancelin attaquera Tréval par un tunnel impeccablement chiffré. N'ouvrez que ce qui est nécessaire.
:::

### Le NAT, ce faux frère

Voici la panne la plus fréquente du chapitre, peut-être du livre. Kermaric veut accéder à Internet. On fait donc ce que l'on fait partout : on traduit les adresses privées en l'adresse publique du routeur.

{{step:ch13-nat}}

{{step:ch13-nat-pings}}

Internet marche ! Et le tunnel ne marche plus. `Destination net unreachable`, répond… l'opérateur, qui n'aurait jamais dû voir passer ce paquet. (Quant au « 0 % de perte », ne lui faites pas confiance : Windows compte aussi les réponses qui disent non.) Que s'est-il produit ?

{{step:ch13-nat-table}}

La seconde ligne avoue tout. Notre `ping` vers `10.30.0.10` a été **traduit** : son expéditeur n'est plus `10.20.0.10`, mais `203.0.113.10`. Et sur un routeur Cisco, le NAT passe **avant** la crypto map. Quand la liste demande « ce paquet vient-il de `10.20.0.0/24` ? », la réponse est devenue non. Il part en clair, vers une adresse privée, et l'opérateur le renvoie dans ses buts.

::: question
Il faut donc choisir entre Internet et le tunnel ?
:::

Non : il faut dire au NAT de ne pas toucher à ce qui est destiné au tunnel. C'est l'**exemption de NAT** (*NAT exemption*). La liste du NAT commence par des refus :

{{step:ch13-exemption}}

`deny` signifie ici « ne traduis **pas** ». Dans l'ordre : pas vers Tréval, pas vers Ancelin, et le reste, si.

{{step:ch13-exemption-pings}}

Internet, Ancelin, Tréval : les trois.

::: remember
Tout nouveau tunnel sur un routeur qui fait du NAT demande **deux** listes : la crypto ACL (« protège ceci ») et l'exemption (« ne traduis pas ceci »). La seconde s'oublie. Le symptôme : `encaps` reste à zéro, et l'opérateur répond *unreachable*.
:::

### Quand les deux côtés ont la même adresse

Dernier cas, que l'on rencontre au premier rachat d'entreprise venu. Votre réseau est `192.168.1.0/24`. Celui d'en face aussi. Un poste qui cherche `192.168.1.50` pense qu'il est dans la même pièce : il ne demandera **jamais** à la passerelle. Aucun tunnel n'y peut rien.

Deux issues :

- **changer l'adressage** d'un des deux sites. C'est long, c'est propre, c'est définitif ;
- **traduire exprès** : chaque côté montre à l'autre un réseau d'emprunt, `172.16.1.0/24` pour l'un, `172.16.2.0/24` pour l'autre, avec une correspondance une à une. Cela marche, et cela embrouillera tous ceux qui passeront après vous.

::: info
La vraie solution est la prévention. En choisissant `10.10`, `10.20`, `10.30`, `10.40` pour les Moulins, on n'a pas fait preuve d'imagination, et c'est tant mieux. Évitez surtout `192.168.0.0/24` et `192.168.1.0/24` : ce sont les réseaux de toutes les box du monde, et de tous les hôtels où vos commerciaux dormiront.
:::

### Exercice : dites-moi pourquoi

*Sans terminal.* Un routeur Cisco relie deux sites. Pour chaque symptôme, donnez la cause la plus probable et la vérification.

1. Le tunnel est monté, `encaps` et `decaps` montent, mais le nouveau réseau « atelier » ne passe pas.
2. Le matin où l'on a mis en place l'accès à Internet, `encaps` a cessé d'augmenter.
3. En face, un FortiGate. Son `rx` monte, son `tx` reste à zéro.
4. Un FortiGate affiche `selectors(total,up): 4/3` depuis ce matin. Les utilisateurs de trois sites sur quatre sont contents.
5. Un strongSwan porte `leftsubnet=10.50.0.0/24,10.51.0.0/24`. Le premier réseau marche toujours ; le second, un jour sur deux.

#### Correction

1. L'atelier n'est pas dans la crypto ACL (d'un côté, ou des deux). `show crypto session` : combien de lignes `IPSEC FLOW` ?
2. L'exemption de NAT manque. `show ip nat translations` montrera des destinations privées qui n'ont rien à faire là.
3. Le FortiGate **reçoit** et ne répond pas dans le tunnel. Soit une politique refuse, soit la **route** du retour manque. `get router info routing-table static`, puis les politiques.
4. Rien n'est « presque monté » : trois sélecteurs vont bien, le quatrième est mort. `diagnose vpn tunnel list name …`, et l'on cherche le `proxyid` dont `sa=0`. Son réseau vous dit quel site appeler, et le journal pourquoi il a échoué.
5. L'autre côté rétrécit la proposition au premier réseau. Le second ne marche que les jours où c'est l'autre qui commence. Une `conn` par réseau, ou un seul réseau qui résume les deux : `10.50.0.0/15`.

::: summary
- **Par politique** : une liste décide de ce qui est chiffré (crypto map, `ipsec policy`). **Par route** : le tunnel est une interface (FortiGate, VTI).
- Une ligne de crypto ACL donne **une paire de SA**. Chaque réseau ajouté l'est des deux côtés.
- En IKEv2, une CHILD_SA peut porter **plusieurs** sélecteurs, mais le répondeur a le droit de **rétrécir** la liste, sans prévenir. Une phase 2 par réseau, ou un réseau qui les résume.
- `selectors(total,up)` compte sélecteur par sélecteur : `2/1` est une panne.
- Sur un FortiGate, des **politiques** filtrent ce qui circule dans le tunnel. Ailleurs, pensez-y.
- Le **NAT passe avant** la crypto map : il faut une **exemption** pour chaque réseau distant.
- Deux sites au même adressage : changer, ou traduire. Mieux : prévoir.
:::
