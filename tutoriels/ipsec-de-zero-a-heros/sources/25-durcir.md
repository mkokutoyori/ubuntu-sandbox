## Durcir

Tous les tunnels sont debout. Les quatre moulins se parlent, et depuis une semaine, personne ne vous a téléphoné. C'est le moment le plus dangereux : celui où l'on range la documentation et où l'on passe à autre chose.

Car « ça marche » et « c'est sûr » sont deux phrases différentes. Un tunnel qui accepte encore une recette de 1998 marche très bien. Une passerelle dont la page d'administration est ouverte au monde entier marche très bien aussi. Elle marche même pour des gens que vous ne connaissez pas.

**Durcir** (*hardening*), c'est passer derrière soi et retirer. On n'ajoute presque rien dans ce chapitre. On enlève ce qui ne sert plus, ce qui n'a jamais servi, et ce qui pourrait servir à quelqu'un d'autre.

### Trois surfaces

Une passerelle IPsec présente au monde trois faces. Nous allons les prendre dans l'ordre.

| La surface | La question | Ce que l'on retire |
|---|---|---|
| **la négociation** | que suis-je prêt à accepter ? | versions, modes, algorithmes et clés dépassés |
| **la porte** | de qui j'écoute les demandes ? | tout ce qui n'est pas un correspondant connu |
| **la gestion** | qui peut me configurer, et d'où ? | les accès ouverts, les protocoles en clair |

::: warning
Durcir, c'est aussi la meilleure façon de couper le réseau un mardi à 11 heures. Trois précautions, sans exception : une **sauvegarde** de la configuration avant, un accès de **secours** qui ne passe pas par le tunnel que l'on modifie, et **un changement à la fois**, vérifié avant le suivant.
:::

### La négociation : adieu, IKEv1

Au chapitre 8, je vous avais dit que le tunnel de Kermaric à Ancelin resterait en IKEv1 « quelque temps encore ». Le temps est écoulé. Il a bien rempli son rôle d'auto-école ; en 2023, la RFC 9395 a officiellement déclaré IKEv1 obsolète, et aucun auditeur ne vous en fera compliment.

On en profite pour changer sa clé. `Meule-Bise-1187` est jolie, elle se dicte au téléphone, et c'est bien le problème : elle est faite de deux mots du dictionnaire et d'un nombre. Une clé pré-partagée n'a pas besoin d'être jolie. Personne ne la tapera jamais de mémoire. Laissons une machine la tirer au sort :

{{step:ch25-cle-neuve}}

Vingt-quatre octets de hasard, écrits en trente-deux caractères. Elle n'est dans aucun dictionnaire, et elle ne ressemble à rien. Votre tirage sera évidemment différent du mien.

::: remember
Une clé pré-partagée se **génère**, elle ne s'invente pas. Trente-deux caractères au hasard, une clé différente par tunnel, rangée dans un coffre. Jamais dans un courriel, jamais dans le tableur « mots_de_passe_final_v3 ».
:::

À Kermaric, vous connaissez toutes les pièces depuis le chapitre 8 :

{{step:ch25-v2-cisco}}

Trois lignes méritent un arrêt. `group 19` et `set pfs group19` : tant qu'à changer, on prend une courbe elliptique partout. `lifetime 28800` : huit heures, au lieu des vingt-quatre par défaut. Et `dpd 10 3 periodic`, cette fois **dans** le profil : la détection du correspondant mort, promise au chapitre 10.

Remarquez aussi que la carte `MOULINS` n'a pas bougé. On a seulement accroché un profil à sa ligne 10, et c'est lui qui la fait changer de siècle.

À Ancelin, on fait passer le correspondant de l'autre côté :

{{step:ch25-v2-huawei}}

L'ordre compte : `version 2` d'abord, `undo version 1` ensuite. Un correspondant doit toujours parler au moins une langue, et VRP refuse qu'on lui retire la dernière. Il réutilise la proposition 20, celle de Tréval. Une recette de moins à surveiller.

{{step:ch25-v2-raz}}

{{step:ch25-v2-ping}}

{{step:ch25-v2-etat}}

`READY`, groupe 19. Et `show crypto isakmp sa`, qui ne parle que d'IKEv1, est vide. Pour toujours. L'autre sens, silo compris :

{{step:ch25-v2-retour}}

### Le double fond du placard

Il reste à jeter les anciennes pièces. Une configuration que l'on n'utilise plus n'est pas neutre : c'est une porte dont on a oublié l'existence.

{{step:ch25-placard-vider}}

Plus de clé, plus de politique. Vérifions que le placard est vide :

{{step:ch25-placard-surprise}}

::: question
Mais… d'où sortent-elles, celles-là ? Je viens de tout supprimer !
:::

Justement. Quand il n'y a **aucune** politique ISAKMP configurée, IOS en propose huit de lui-même, les politiques **par défaut**. Et regardez ce qu'il a sorti de la cave : triple DES, MD5, groupe 2. Tant que votre politique 10 existait, elles restaient cachées. En la supprimant, vous venez de rendre le routeur **moins** sûr qu'avant.

C'est la grande leçon du durcissement : on ne vérifie pas ce que l'on a tapé, on vérifie **ce qui reste**.

{{step:ch25-placard-fermer}}

`no crypto isakmp default policy`, et la liste est enfin vide. Le mode agressif, lui, est déjà refusé depuis le chapitre 23. Côté Ancelin :

{{step:ch25-placard-huawei}}

Une seule proposition, la bonne.

### La porte : à qui répond-on ?

Une passerelle IPsec écoute sur UDP 500 et 4500, face à Internet, jour et nuit. N'importe qui peut lui envoyer un premier message, et elle fera l'effort d'y réfléchir. C'est une invitation à la faire réfléchir **beaucoup**. Et le jour où l'on trouvera une faille dans la façon dont elle lit ce premier message, tout le monde aura son adresse.

Or, combien de gens ont une raison légitime de parler IKE à Kermaric ? Deux. Nous avons leurs adresses.

La liste de Gaspard fonctionne, mais elle dit `any any` à chaque ligne. En voici une digne de ce nom :

{{step:ch25-porte-cisco}}

Lisez-la comme un videur lit sa feuille. Les **passerelles**, nommément, pour UDP 500, UDP 4500 et le protocole 50. Puis les messages **ICMP utiles** : on répond au `ping`, et surtout on laisse entrer les `unreachable`, dont fait partie le précieux « paquet trop gros » du chapitre 14. Puis les réponses aux connexions que nos postes ont ouvertes. Et `deny ip any any log` : tout le reste dehors, en prenant le nom.

Une astuce de méthode : la nouvelle liste porte un **nouveau nom**. On l'écrit tranquillement, puis on bascule l'interface en une seule ligne, et l'on jette l'ancienne après. L'interface n'est jamais restée sans gardien, et le retour en arrière aurait tenu en une ligne aussi.

{{step:ch25-porte-pings}}

Ancelin, Tréval, Internet : les trois passent. Et un curieux, que voit-il ?

{{step:ch25-porte-curieux}}

`filtered` : ni « ouvert », ni « fermé », pas même une réponse. Pour le port 500, `nmap` avoue son ignorance (`open|filtered`) : en UDP, un silence peut tout vouloir dire. Le routeur, lui, sait ce qu'il a fait :

{{step:ch25-porte-compteurs}}

Des correspondances sur les lignes des passerelles, et des curieux dans la dernière. Une liste d'accès dont **aucun** compteur ne bouge est une liste qui n'est posée nulle part ; vous savez maintenant le repérer.

La même porte, à Ancelin :

{{step:ch25-porte-huawei}}

`traffic-filter inbound` pose la liste sur l'interface. Le protocole s'écrit par son numéro, `permit 50`. Et à Brézac :

{{step:ch25-porte-linux}}

Trois remarques sur celle-ci :

- la politique `DROP` est posée **en dernier**. Dans l'autre ordre, à distance, vous vous seriez enfermé dehors à la première ligne ;
- `-m policy --dir in --pol ipsec` veut dire « seulement si ce paquet **sort du tunnel** ». Quelqu'un qui se ferait passer pour `10.10.0.0/24` depuis Internet resterait à la porte ;
- `netfilter-persistent save` écrit les règles sur le disque. Sans lui, le premier redémarrage effacerait tout.

{{step:ch25-porte-verifier}}

{{step:ch25-porte-linux-dehors}}

::: question
Et Tréval ? Vous l'avez oublié !
:::

Non. Tréval attend aussi les **nomades** de la partie 3. Solène appellera d'un hôtel que ni vous ni elle ne connaissez encore : impossible de filtrer sur son adresse. Tréval doit donc rester à l'écoute du monde entier, sur UDP 500 et 4500. C'est un choix, et il a un prix : c'est **cette** passerelle qu'il faut mettre à jour la première, et dont il faut lire le journal. Un choix assumé, écrit quelque part, n'est pas un oubli.

::: info
Contre ceux qui voudraient noyer une passerelle sous les demandes, IKEv2 a prévu une parade, le **cookie** : au-delà d'un certain nombre de négociations commencées, la passerelle exige que l'appelant prouve qu'il existe vraiment à l'adresse indiquée, avant de faire le moindre calcul. Chez Cisco, `crypto ikev2 cookie-challenge` règle ce seuil.
:::

### La gestion : qui tient les clés du camion ?

Vous pouvez avoir les plus beaux tunnels du pays. Si l'on peut se connecter à la passerelle elle-même avec un mot de passe d'usine, tout le reste est de la décoration.

Trois principes : jamais depuis Internet, jamais en clair, et chacun sous son nom. À Kermaric :

{{step:ch25-gestion-cisco}}

`transport input ssh` ferme la porte à Telnet, qui envoie le mot de passe en clair. `access-class GESTION in` n'accepte que le réseau de Tréval. `exec-timeout 5 0` raccroche après cinq minutes d'inactivité, parce que vous finirez par partir déjeuner. À Ancelin, les mêmes idées :

{{step:ch25-gestion-huawei}}

Et à Tréval :

{{step:ch25-gestion-fgt}}

`allowaccess ping` sur la patte Internet : pas de page d'administration dehors, c'était fait depuis le chapitre 2. Il manquait un mot de passe, et `trusthost1`, qui dit d'où l'administrateur a le droit de se connecter.

Essayons, depuis le serveur de Tréval, à travers le tunnel :

{{step:ch25-gestion-ok}}

Puis Kermaric :

{{step:ch25-gestion-vieux}}

Refusé, mais pas par le mot de passe. Le client et le routeur ne sont pas d'accord sur les **algorithmes** ! Eh oui, SSH aussi a sa négociation. Ce vieil IOS ne sait faire que du Diffie-Hellman avec SHA-1, dont les clients modernes ne veulent plus. On peut l'accepter exprès, pour cette connexion-là :

{{step:ch25-gestion-vieux-ok}}

::: warning
Le `+` ajoute l'algorithme **pour cette commande seulement**. Ne l'écrivez pas dans la configuration générale du client. Et notez le problème quelque part : un routeur qui ne sait plus parler aux outils d'aujourd'hui arrive en fin de carrière. C'est un constat, il a sa place dans un rapport. Nous en écrirons un au prochain chapitre.
:::

Enfin, depuis un poste qui n'a rien à faire là :

{{step:ch25-gestion-refus}}

Deux portes closes. Le poste d'Ancelin peut utiliser le tunnel, il ne peut pas toucher à la passerelle.

### Les durées, le DPD, la PFS

Les réglages du chapitre 10, relus avec un œil de contrôleur. À Tréval, la phase 2 était restée à la valeur d'usine, 43 200 secondes, soit douze heures. En face, on disait une heure. Pas de panne, la durée la plus courte l'emporte. Mais deux chiffres différents pour une même chose, c'est une question que l'on se posera un jour de panne :

{{step:ch25-durees-fgt}}

| | Notre règle | Pourquoi |
|---|---|---|
| Phase 1 | 8 à 24 h | se ré-authentifier de temps en temps, sans excès |
| Phase 2 | 1 h | peu de données sous une même clé |
| PFS | toujours, groupe 19 ou mieux | un secret volé n'ouvre qu'une heure |
| DPD | des deux côtés | un correspondant mort ne reste pas une heure en vie |

### Changer une clé sans couper

Une clé vieillit. Des gens l'ont vue, certains sont partis. Il faut donc la **remplacer** de temps en temps : une fois par an, et le jour même où quelqu'un qui la connaissait quitte l'entreprise. Beaucoup de gens ne le font jamais, par peur de la coupure. Regardez comme c'est simple. Une clé neuve :

{{step:ch25-rotation-cle}}

D'abord à Ancelin, et à Ancelin seulement :

{{step:ch25-rotation-huawei}}

Les deux côtés ne sont plus d'accord. Tout s'arrête ?

{{step:ch25-rotation-pendant}}

Pas du tout. La clé pré-partagée ne chiffre **rien**. Elle ne sert qu'à se reconnaître, au moment des présentations, et ces présentations ont déjà eu lieu. Les clés du tunnel viennent de Diffie-Hellman. Vous avez donc tout le temps d'aller à Tréval :

{{step:ch25-rotation-fgt}}

{{step:ch25-rotation-verifier}}

{{step:ch25-rotation-verifier-retour}}

::: remember
Changer la clé d'un côté, puis de l'autre, puis **renégocier exprès**. Cette dernière étape est la plus importante : si vous vous êtes trompé, mieux vaut l'apprendre maintenant, devant votre clavier, que cette nuit, au renouvellement.
:::

### Avant, après

| | Au début du chapitre | Maintenant |
|---|---|---|
| **Kermaric** (Cisco) | IKEv1 vers Ancelin, groupe 14, clé en français, politiques par défaut en embuscade, liste `any any` | IKEv2 partout, groupe 19, clé tirée au sort, aucune politique IKEv1, liste nominative, SSH depuis Tréval |
| **Ancelin** (Huawei) | deux propositions, IKEv1, aucun filtre | une proposition, IKEv2 seul, `traffic-filter`, SSH depuis Tréval |
| **Tréval** (FortiGate) | mot de passe absent, administration depuis tout le moulin et ailleurs, durées d'usine | mot de passe, `trusthost`, une heure en phase 2 |
| **Brézac** (Linux) | tout ouvert, SSH compris | `DROP` par défaut, Tréval seul pour IKE et ESP, SSH par le tunnel seulement |

Comptez les lignes de configuration IPsec : il y en a **moins** qu'avant. C'est le signe d'un durcissement réussi.

### Exercice : le tunnel bien élevé

Un fournisseur a demandé à Gaspard « un peu de compatibilité, au cas où ». Gaspard est serviable. À Tréval :

{{step:ch25-exo-coulisses}}

{{step:ch25-exo-marche}}

« Vous voyez, dit Gaspard, ça marche pareil ! »

1. Le tunnel est-il moins sûr qu'il y a cinq minutes ? Quel algorithme utilise-t-il en ce moment ?
2. Démontrez-lui le danger. Vous avez la main sur Ancelin : faites-en, pour deux minutes, un équipement de 2005.
3. Remettez tout en ordre, et prouvez que la vieille recette est désormais **refusée**.

#### Correction

**1.** En ce moment, il utilise la recette forte : les deux côtés la préfèrent. C'est ce qui rend la chose si trompeuse. Le danger n'est pas dans ce qui est négocié aujourd'hui, mais dans ce qui **pourrait** l'être. Tréval vient de déclarer qu'il accepterait 3DES, SHA-1 et le groupe 2.

**2.** Déguisons Ancelin :

{{step:ch25-exo-vieil-equipement}}

{{step:ch25-exo-hop}}

{{step:ch25-exo-constat}}

`3DES`, `SHA1`. Pas une alerte, pas un avertissement, et le `ping` répond aussi vite. Voilà ce que signifie « au cas où » : le cas s'est présenté, et personne ne l'a su.

**3.** On retire, et on essaie de nouveau **avec** le vieil équipement :

{{step:ch25-exo-reparer}}

{{step:ch25-exo-refus}}

Cette panne-là, on la savoure : c'est la preuve que la porte est fermée. Ancelin peut redevenir moderne :

{{step:ch25-exo-remettre}}

{{step:ch25-exo-verifier}}

::: remember
Un durcissement se teste **à l'envers**. Il ne suffit pas de montrer que le bon passe. Il faut montrer que le mauvais ne passe **pas**.
:::

::: summary
- Durcir, c'est **retirer** : trois surfaces, la négociation, la porte, la gestion.
- **Négociation** : IKEv2 seul, une seule recette, groupe 19 ou mieux, PFS, clés **générées** et propres à chaque tunnel.
- Chez Cisco, supprimer la dernière politique fait réapparaître celles d'usine : `no crypto isakmp default policy`. On vérifie toujours **ce qui reste**.
- **Porte** : UDP 500, UDP 4500 et protocole 50, seulement depuis les passerelles connues. Tréval fait exception, à cause des nomades, et c'est **écrit**.
- Un filtre neuf porte un nom neuf : on bascule en une ligne. Le `DROP` se pose en dernier.
- **Gestion** : SSH, depuis le réseau d'administration, sous un compte à soi.
- Changer une clé ne coupe rien : elle ne sert qu'aux présentations. Un côté, l'autre, puis une renégociation **volontaire**.
- Un durcissement se prouve en montrant que le mauvais est refusé.
:::
