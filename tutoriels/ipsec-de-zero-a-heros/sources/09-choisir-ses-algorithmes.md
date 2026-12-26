## Choisir ses algorithmes

Jusqu'ici, je vous ai dicté les algorithmes : AES-256, SHA-256, groupe 14, et vous avez recopié sans protester. C'est très mal. La prochaine fois, ce ne sera pas moi qui dicterai, mais un partenaire pressé, un tutoriel de 2009 ou un équipement qui propose tout ce qu'il connaît. Il faut que **vous** sachiez dire non.

### Le menu, avec les plats périmés

Demandons à Kermaric ce qu'il sait faire. Le `?` d'IOS liste les choix possibles :

{{step:ch09-menu}}

Tout est là, le meilleur et le pire, sans la moindre étiquette. `des` y figure à côté d'`aes`, comme si l'un valait l'autre. Un routeur est un serveur de restaurant très poli : il vous apportera le poisson de la semaine dernière sans sourciller, si c'est ce que vous commandez.

### Trois questions, et non une seule

Avant de faire le tri, mettons de l'ordre. « Quel algorithme ? » est une mauvaise question, parce qu'elle en cache trois, et qu'un algorithme parfait pour l'une est hors sujet pour l'autre :

1. **Qui cache ?** Le chiffrement : AES, 3DES. Il transforme le paquet en bruit.
2. **Qui scelle ?** L'intégrité : HMAC-SHA-256, HMAC-MD5. Elle garantit que le bruit n'a pas été modifié en route.
3. **Qui fabrique le secret ?** Le groupe Diffie-Hellman, aidé d'un quatrième rôle discret, la **PRF**, dont nous reparlerons.

Et ces trois questions se posent **deux fois** : une fois pour la négociation (phase 1), une fois pour les données (phase 2). Six cases à remplir, parfois sept. Si vous n'en voyez que quatre sur la fiche d'un partenaire, les deux autres ont été remplies par un réglage par défaut, et vous venez de trouver votre prochaine panne.

### Ce que l'on jette

**DES** (1977). Une clé de 56 bits. En 1998, une machine construite pour l'occasion l'a cassée en 56 heures. Aujourd'hui, c'est l'affaire d'une location à l'heure. À jeter.

**3DES.** Trois fois DES à la suite. Plus solide, mais lent, et surtout il chiffre par petits blocs de 8 octets : au bout de quelques dizaines de gigaoctets sous une même clé, des blocs identiques finissent par apparaître et trahissent le contenu. À jeter.

**MD5** (1992). On sait fabriquer deux fichiers différents qui ont la même empreinte. Dans un HMAC, l'attaque ne s'applique pas directement, mais personne ne vous félicitera de l'avoir gardé. À jeter.

**SHA-1** (1995). Même maladie, déclarée en 2017 par une démonstration publique. On le tolère encore dans un HMAC, le temps de s'en débarrasser. À remplacer.

**Groupes Diffie-Hellman 1, 2 et 5.** Des nombres premiers de 768, 1 024 et 1 536 bits. Le premier a été cassé, le deuxième est à la portée d'un État, le troisième n'a plus de marge. À jeter. Le **24** s'annonce en 2 048 bits, mais sa construction a perdu la confiance des cryptographes ; laissez-le aussi.

::: error
Le pire n'est pas de *choisir* un algorithme périmé : c'est de le **laisser dans la liste** « au cas où ». Une négociation retient ce que les deux côtés acceptent. Ce que vous n'avez pas retiré peut, un jour, être retenu.
:::

### Ce que l'on garde

| Rôle | Très bien | Acceptable | À bannir |
|---|---|---|---|
| Chiffrement | AES-GCM (128 ou 256) | AES-CBC (128 ou 256) + HMAC | DES, 3DES |
| Intégrité | incluse dans GCM, HMAC-SHA-256, 384, 512 | — | MD5, SHA-1 |
| Diffie-Hellman | 19, 20, 21 (courbes), 15, 16 | 14 | 1, 2, 5, 24 |
| Version | IKEv2 | IKEv1 mode principal | IKEv1 mode agressif |

Ne me croyez pas sur parole. Trois documents font autorité, et vous pourrez les citer en réunion :

- la **RFC 8221** dit quels algorithmes ESP doit, devrait ou ne doit plus utiliser ;
- la **RFC 8247** fait la même chose pour IKEv2 ;
- en France, l'**ANSSI** publie des *Recommandations de sécurité relatives à IPsec*. C'est court, c'est en français, et c'est ce que l'auditeur aura sous le bras.

### Quel groupe Diffie-Hellman ?

Une chaîne vaut son maillon le plus faible. Chiffrer en AES-256 avec une clé négociée en groupe 2, c'est mettre une porte de coffre-fort sur une cabane. Voici la solidité approximative de chaque groupe, comparée à celle d'une clé symétrique :

| Groupe | Nature | Octets envoyés | Équivaut à une clé de |
|---|---|---|---|
| 2 | premier de 1 024 bits | 128 | 80 bits |
| 14 | premier de 2 048 bits | 256 | 112 bits |
| 15 | premier de 3 072 bits | 384 | 128 bits |
| 19 | courbe elliptique, 256 bits | 64 | 128 bits |
| 20 | courbe elliptique, 384 bits | 96 | 192 bits |

La ligne 19 vaut le détour : **plus solide** que le groupe 14, avec quatre fois moins d'octets et beaucoup moins de calcul. C'est la magie des **courbes elliptiques**. Le principe est celui de nos farines mélangées, facile dans un sens et désespérant dans l'autre ; seul le mélangeur a changé.

Le groupe 14 reste honorable, mais les 2 048 bits ne sont plus recommandés au-delà de 2030. Un tunnel vit souvent dix ans. Faites le calcul.

### PFS : ne pas mettre tous ses œufs dans la même négociation

Rappelez-vous : la phase 1 fait un Diffie-Hellman, et la phase 2 tire ses clés du secret obtenu. Pendant huit heures, tous les tunnels découlent donc du **même** secret. Si quelqu'un met la main dessus un jour, il ouvre les huit heures.

Le **PFS** (*Perfect Forward Secrecy*, « confidentialité persistante ») corrige cela en refaisant un Diffie-Hellman **à chaque phase 2**. Chaque tunnel a son propre secret, sans parenté avec les autres. Le prix : quelques millisecondes par heure. Activons-le entre Kermaric et Ancelin, d'abord à Kermaric :

{{step:ch09-pfs-cisco}}

Tentons alors un appel depuis Ancelin, qui n'est au courant de rien :

{{step:ch09-pfs-seul}}

::: question
Encore une demi-panne ?
:::

Encore une, et de la même famille que l'énigme du matin. Kermaric **exige** désormais le PFS ; Ancelin ne le propose pas ; Kermaric refuse. Dans l'autre sens, Kermaric le proposerait et Ancelin s'en accommoderait. Conclusion : le PFS, comme tout le reste, se règle **des deux côtés**.

{{step:ch09-pfs-huawei}}

{{step:ch09-pfs-raz}}

Que voit-on passer ? Comparons les tailles des neuf messages :

{{step:ch09-pfs-ecoute}}

{{step:ch09-pfs-ping}}

{{step:ch09-pfs-lecture}}

Les messages 7 et 8, ceux du mode rapide, faisaient 216 octets au chapitre 7. Ils en font **472** : exactement 256 de plus, une valeur Diffie-Hellman du groupe 14. Même chiffré, un message en dit long par sa taille.

{{step:ch09-pfs-vue}}

### GCM : chiffrer et sceller d'un seul geste

Avec AES-CBC, chaque paquet est traité deux fois : une fois pour chiffrer, une fois pour sceller. **AES-GCM** fait les deux en une seule passe. C'est plus rapide, les processeurs l'accélèrent, et il y a moins d'octets à transporter. On parle de chiffrement **authentifié** (AEAD, *Authenticated Encryption with Associated Data*).

Offrons-le au tunnel Tréval – Kermaric, avec le groupe 19 et le PFS. D'abord Tréval :

{{step:ch09-gcm-fgt}}

Puis Kermaric :

{{step:ch09-gcm-cisco}}

Il n'y a pas de `hmac` dans ce transform-set, et ce n'est pas un oubli : GCM porte son sceau en lui. Vous remarquerez aussi que nous gardons `aes-cbc-256` et passons à SHA-384 pour la **négociation** elle-même. Les deux choix, phase 1 et phase 2, sont indépendants.

{{step:ch09-gcm-raz}}

Mettons les deux recettes côte à côte. Le même `ping`, une fois depuis Tréval (GCM), une fois depuis Ancelin (CBC) :

{{step:ch09-gcm-ecoute}}

{{step:ch09-gcm-ping}}

{{step:ch09-cbc-ping}}

{{step:ch09-gcm-lecture}}

Nous avons envoyé deux tailles : un petit paquet de 84 octets, et un gros de 1 400. Pour le petit, **120** octets d'ESP contre **136**. D'où viennent les 16 octets gagnés ? D'un vecteur d'initialisation plus court (8 au lieu de 16), et d'un remplissage plus fin (GCM n'exige pas de compléter des blocs de 16 octets). Pour le gros, 1 436 contre 1 448 : le gain est du même ordre, mais noyé dans la masse.

{{step:ch09-gcm-ike}}

`DH Grp:19`, `PFS: Y`, `esp-gcm 256`, `IV size: 8 bytes`. Et `plaintext mtu` a gagné huit octets ; patience, le chapitre 14 arrive.

### Peser toutes les recettes

Puisque la balance est sortie, continuons. Il nous manque la recette d'antan, 3DES et SHA-1, et la recette du perfectionniste, AES-256 et SHA-512. Préparons les deux d'un coup, des deux côtés, et commençons par la première :

{{step:ch09-peser-cisco}}

{{step:ch09-peser-huawei}}

{{step:ch09-peser-ecoute}}

{{step:ch09-peser-ping-1}}

Puis la seconde :

{{step:ch09-peser-bascule-cisco}}

{{step:ch09-peser-bascule-huawei}}

{{step:ch09-peser-ping-2}}

{{step:ch09-peser-lecture}}

Ajoutez à chaque ligne les 20 octets de l'en-tête IP extérieur, et vous obtenez ce qui voyage vraiment :

| Recette ESP | Paquet de 84 | Paquet de 1 400 | Surpoids |
|---|---|---|---|
| 3DES, SHA-1 | 136 | 1 456 | 52 à 56 |
| AES-256-GCM | 140 | 1 456 | 56 |
| AES-256-CBC, SHA-256 | 156 | 1 468 | 68 à 72 |
| AES-256-CBC, SHA-512 | 172 | 1 484 | 84 à 88 |

Trois leçons.

**Les octets ne font pas la sécurité.** La recette la plus légère est aussi la pire. 3DES travaille par blocs de 8 octets et SHA-1 est tronqué à 12 : c'est maigre, et c'est à jeter. GCM pèse le même poids en étant irréprochable. Voilà pourquoi tout le monde y va.

**SHA-512 se paie.** Son sceau est tronqué à 32 octets au lieu de 16. Seize octets de plus sur **chaque** paquet, pour une solidité dont personne n'a l'usage : on ne sait pas mieux contrefaire un HMAC-SHA-256. Le perfectionnisme a un prix, et ici il n'achète rien.

**Ce sont les petits paquets qui souffrent.** Un transfert de fichiers perd 4 % ; une conversation téléphonique, faite de paquets d'une soixantaine d'octets, peut doubler de volume. Si vos moulins se téléphonent à travers le tunnel, la recette compte davantage que si vous y passez des sauvegardes.

On range les balances :

{{step:ch09-peser-retour-cisco}}

{{step:ch09-peser-retour-huawei}}

{{step:ch09-peser-verifier}}

::: warning
GCM a une exigence absolue : ne **jamais** utiliser deux fois le même vecteur d'initialisation avec la même clé. Les équipements s'en chargent en utilisant un compteur. C'est une raison de plus de renouveler les clés, et de ne jamais en installer « à la main ».
:::

### La PRF, le rôle que l'on oublie

Relisez l'état de l'IKE SA, un peu plus haut : `PRF: SHA384, Hash: SHA384`. Deux fois le même nom, pour deux métiers différents. `Hash`, c'est le **sceau** des messages de négociation. La **PRF** (*Pseudo-Random Function*, « fonction pseudo-aléatoire »), c'est la **machine à clés** : on y verse le secret Diffie-Hellman, il en sort toutes les clés du tunnel, autant qu'on en veut, sans rapport visible entre elles.

En IKEv1, on ne se posait pas la question : une seule case, `hash`, servait aux deux. En IKEv2, ce sont deux cases distinctes. Par défaut, IOS remplit la seconde avec la première, et personne ne s'en aperçoit… jusqu'au jour où l'équipement d'en face ne fait pas le même choix. Provoquons ce jour-là :

{{step:ch09-prf-casser}}

{{step:ch09-prf-ecoute}}

{{step:ch09-prf-ping}}

{{step:ch09-prf-lecture}}

`prf id=#5`, c'est SHA-256 ; `integ id=#13`, SHA-384. Tréval, dont la ligne dit `aes256-sha384`, attend SHA-384 pour **les deux**. Refus, `no_protocol_chosen`, avant même de parler de clé. Vous pouvez relire dix fois « AES-256, SHA-384, groupe 19 » sur les deux feuilles et jurer qu'elles sont identiques : la septième case n'y figure pas.

Là où l'on ne peut plus l'oublier, c'est lorsque la **négociation** elle-même passe en GCM. Il n'y a alors plus de hachage du tout, puisque GCM scelle sans aide ; il ne reste donc que la PRF, et il faut la nommer :

{{step:ch09-ike-gcm-cisco}}

{{step:ch09-ike-gcm-fgt}}

{{step:ch09-ike-gcm-ping}}

{{step:ch09-ike-gcm-vue}}

`Encr: AES-GCM`, `PRF: SHA384`, `Hash: None`. Chez Fortinet, la même chose s'écrit en un seul mot, `aes256gcm-prfsha384`. Joli.

::: question
Alors, on garde cela ?
:::

C'est une excellente recette, et si vos deux équipements la connaissent, prenez-la. Mais la négociation, ce sont quelques messages par jour : le gain en octets est nul, et AES-CBC avec SHA-384 y est tout aussi solide. En revanche, bien des matériels un peu anciens ne savent pas la faire. Nous gardons donc GCM là où il rapporte, sur les données, et nous revenons à la recette écrite sur la feuille :

{{step:ch09-ike-retour-cisco}}

{{step:ch09-ike-retour-fgt}}

{{step:ch09-ike-retour-ping}}

### Et les durées de vie ?

Les valeurs courantes, qui conviennent à presque tout le monde :

- phase 1 (IKE SA) : de 8 à 24 heures ;
- phase 2 (Child SA) : 1 heure, ou un volume de données.

Plus court n'est pas « plus sûr » : c'est plus de négociations, donc plus d'occasions de panne. Nous verrons le renouvellement à l'œuvre au prochain chapitre.

### Comment choisir, en cinq minutes

On ne choisit pas un algorithme comme on choisit une couleur. On répond à quelques questions, dans l'ordre, et la recette tombe toute seule :

| La question | Si oui | Si non |
|---|---|---|
| Les deux équipements connaissent-ils IKEv2 ? | IKEv2, et rien d'autre | IKEv1, mode principal |
| Connaissent-ils AES-GCM pour ESP ? | `aes256gcm` | AES-256-CBC et SHA-256 |
| Connaissent-ils les courbes ? | groupe 19 ou 20 | groupe 14, 15 si possible |
| Le contenu doit-il rester secret plus de dix ans ? | groupe 20, SHA-384, PFS obligatoire | groupe 19, SHA-256, PFS quand même |
| Un des deux boîtiers est-il petit, ou le lien très rapide ? | GCM d'abord, il est accéléré par le processeur | GCM aussi, il n'a que des avantages |
| Faut-il laisser un second choix « au cas où » ? | non | non |

La dernière ligne n'est pas une faute de frappe.

Deux conseils encore. **Équilibrez** : un groupe 20 devant une clé AES-128, ou l'inverse, c'est de l'argent jeté du côté fort. Et **notez pourquoi** : dans trois ans, quelqu'un lira « SHA-256 au lieu de 384 » et se demandera si c'était une décision ou un oubli.

### Notre feuille, version 2

Voici la recette que je vous propose d'afficher au mur :

::: remember
**IKEv2, AES-256 et SHA-256 (ou mieux) pour la négociation, AES-256-GCM pour ESP, groupe 19 ou 20, PFS activé, une clé pré-partagée longue et aléatoire par tunnel, ou un certificat. Et rien d'autre dans la liste.**
:::

### Exercice : la fiche du partenaire

*Sans terminal.* Un transporteur veut se raccorder aux Moulins. Il envoie ceci, avec la mention « configuration standard, éprouvée depuis 2008 » :

| Paramètre | Valeur |
|---|---|
| Version | IKEv1, mode agressif |
| Phase 1 | 3DES, MD5, groupe 2, 86 400 s |
| Clé pré-partagée | `transport` |
| Phase 2 | 3DES, HMAC-MD5, 28 800 s |
| PFS | non |

1. Relevez ce qui ne va pas, du plus grave au moins grave.
2. Il répond : « De toute façon, tout cela est chiffré, personne ne peut le lire. » Que lui répondez-vous ?
3. Son matériel ne connaît pas GCM ni les courbes elliptiques. Que lui proposez-vous d'acceptable ?

#### Correction

**1.** Le plus grave est la **combinaison** mode agressif et clé `transport` : l'empreinte de la clé passe en clair, et le mot est dans tous les dictionnaires. Un curieux est entré dans l'heure, sans rien « casser ». Viennent ensuite le groupe 2, puis 3DES et MD5. L'absence de PFS aggrave le tout : un secret de phase 1 perdu ouvre 24 heures de trafic. Quant aux durées, huit heures en phase 2 avec 3DES, c'est long : beaucoup de données sous une même clé.

**2.** Qu'un enregistrement se conserve. Ce que l'on ne sait pas lire aujourd'hui se range sur un disque, et se relit dans dix ans, quand les machines auront progressé. La vraie question n'est pas « peut-on lire cela maintenant ? », mais « combien de temps cela doit-il rester secret ? ». La recette de 1902 tient depuis plus d'un siècle.

**3.** Tout matériel correct, même ancien, connaît AES-256, SHA-256 et le groupe 14. Donc : IKEv1 en mode principal si IKEv2 lui manque, AES-256, SHA-256, groupe 14, PFS en groupe 14, une heure en phase 2, et une clé de trente caractères tirée au hasard. Si même cela est impossible, ce n'est pas un problème de configuration, c'est un problème d'achat.

::: summary
- À jeter : **DES, 3DES, MD5, SHA-1**, groupes **1, 2, 5, 24**, mode agressif.
- À préférer : **AES-GCM**, SHA-256 et plus, groupes **19, 20, 21**. Le groupe 14 est acceptable, avec une date de péremption.
- Retirez de la liste ce que vous ne voulez pas : tout ce qui est proposé peut être retenu.
- **PFS** : un nouveau Diffie-Hellman à chaque phase 2. À régler des deux côtés.
- **GCM** chiffre et scelle d'un seul geste, pour 56 octets de surpoids ; AES-CBC et SHA-256 en coûtent 68 à 72, SHA-512 seize de plus.
- La **PRF** fabrique les clés. En IKEv2, c'est une case à part : par défaut, elle suit l'intégrité ; avec GCM, il faut la nommer.
- Références : RFC 8221, RFC 8247, guide IPsec de l'ANSSI.
:::
