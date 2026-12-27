## Solène à l'hôtel

Solène est dans la chambre 12. Elle a un portable sous Windows, un Wi-Fi capricieux, et une commande de quarante sacs à saisir avant le dîner. Elle n'a aucune envie d'apprendre strongSwan, et elle a bien raison.

Bonne nouvelle : elle n'aura **rien à installer**. Windows contient un client VPN IPsec depuis des années. Il parle IKEv2, il sait vérifier un certificat, il sait demander un mot de passe. Il lui manque trois réglages, et c'est tout l'objet de ce chapitre.

Pour l'instant, voici où elle en est :

{{step:ch19-avant}}

L'opérateur de l'hôtel ne connaît pas `10.10.0.20`. Rien d'étonnant, vous ne le connaissiez pas non plus au chapitre 1.

### Qui prouve quoi, et comment ?

Au chapitre 18, deux passerelles se reconnaissaient par certificat, chacune le sien. Faut-il donc un certificat pour Solène ?

On pourrait. C'est même ce qui se fait de plus solide. Mais il faudrait en fabriquer un par personne, le déposer sur chaque portable, le renouveler tous les ans, le révoquer à chaque départ. Pour deux commerciaux, passe encore. Pour deux cents…

IKEv2 autorise quelque chose de très commode : **les deux côtés ne sont pas obligés de se présenter de la même façon**.

- **Tréval** prouve son identité avec son **certificat**. Solène vérifie qu'elle parle bien aux Moulins, et pas au voisin de palier.
- **Solène** prouve la sienne avec un **nom et un mot de passe**.

Cette deuxième partie porte un nom : **EAP** (*Extensible Authentication Protocol*, « protocole d'authentification extensible »). C'est une petite conversation dans la conversation, où l'on peut glisser la méthode de son choix. La nôtre s'appelle **MSCHAPv2**. Le mot de passe n'y circule jamais : le serveur envoie un défi au hasard, et le client répond par un calcul que seul quelqu'un qui connaît le mot de passe pouvait faire.

<figure><img src="figures/ike-eap.svg" alt="Le serveur montre son certificat, puis demande un nom et une réponse à son défi"/><figcaption>D'abord le serveur se présente, ensuite seulement il interroge</figcaption></figure>

::: remember
L'ordre compte. Tréval se présente **en premier**, et Solène vérifie **avant** de répondre au défi. MSCHAPv2 est une vieille méthode, et quelqu'un qui capturerait le défi et la réponse pourrait chercher le mot de passe à loisir. Ici, personne ne les voit : ils voyagent dans l'IKE SA déjà chiffrée, et vers un serveur déjà identifié. C'est le certificat qui protège le mot de passe.
:::

### Côté Tréval : deux personnes et un guichet

D'abord, les personnes. Un compte chacun, et un groupe :

{{step:ch19-comptes}}

Un compte **par personne**. Le jour où l'une d'elles s'en va, on en ferme un seul. Retenez ce détail, il aura son heure de gloire à la fin du chapitre.

Ensuite, le tunnel. Il ressemble à `VPN-ESSAI`, celui du chapitre 16, avec quelques lignes nouvelles :

{{step:ch19-phase1}}

Lisons les nouveautés, dans l'ordre :

- `authmethod signature` et `certificate "FGT-VPN-2"` : c'est ainsi que **Tréval** se présente. Le certificat est celui que nous avons renouvelé au chapitre 18 ;
- `eap enable` et `eap-identity send-request` : c'est ainsi que l'on interroge **le client**. « Votre nom, s'il vous plaît ? » ;
- `authusrgrp "GRP-NOMADES"` : seuls les membres de ce groupe ont le droit d'entrer ;
- `mode-cfg`, de `10.99.0.10` à `10.99.0.50` : l'adresse prêtée, comme au chapitre 16. Quarante et une places, de quoi voir venir ;
- `ipv4-dns-server1` : on leur indique aussi un serveur de noms. Nous nous en servirons au prochain chapitre ;
- `net-device disable` : tous les nomades partagent une seule interface, `VPN-NOMADES`. On écrira les politiques une fois pour toutes.

Et la politique, justement :

{{step:ch19-politique}}

Trois services, un seul réseau. Un portable qui dort à l'hôtel n'a pas à explorer le moulin.

### Côté Windows : une ligne

Au clavier de Solène, maintenant. On peut passer par les fenêtres de Windows, *Paramètres*, *Réseau*, *VPN*. En PowerShell, c'est une ligne, et une ligne se recopie sur deux cents portables :

{{step:ch19-profil}}

`-TunnelType Ikev2` parce que Windows connaît d'autres familles de VPN, `-AuthenticationMethod Eap` pour le nom et le mot de passe. Quant à `-SplitTunneling`, je vous le garde pour tout à l'heure.

On se lance ? `rasdial` est la commande qui compose, du temps où un ordinateur *composait* vraiment un numéro :

{{step:ch19-essai-1}}

::: error
`Remote Access error 13868 - Policy match error` : les deux machines n'ont aucune recette en commun. C'est le `NO_PROPOSAL_CHOSEN` du chapitre 8, en version Windows.
:::

Les trois lignes d'aide qui suivent l'erreur sont un souvenir : elles renvoient à `netcfg.chm`, un fichier d'aide que les Windows récents n'ouvrent plus. Retenez seulement le **numéro** ; c'est lui que l'on cherche, et l'annexe des messages d'erreur le connaît.

Par défaut, le client de Windows propose encore 3DES, SHA-1 et le groupe 2. Vous avez bien lu. Ce sont des réglages d'un autre âge, conservés pour les vieilles passerelles, et Tréval a refusé poliment. Donnons-lui de quoi tenir son rang :

{{step:ch19-algorithmes}}

Six valeurs, que vous savez toutes lire depuis le chapitre 9 : trois pour la phase 1 (`EncryptionMethod`, `IntegrityCheckMethod`, `DHGroup`), trois pour la phase 2 (`CipherTransformConstants`, `AuthenticationTransformConstants`, `PfsGroup`).

{{step:ch19-essai-2}}

Nouvelle erreur : c'est un progrès ! `13801`, *IKE authentication credentials are unacceptable*. Attention au faux ami : ce n'est **pas** le mot de passe de Solène qui est refusé.

::: question
Alors, quelles « informations d'identification » sont inacceptables ?
:::

Celles de **Tréval**. Le FortiGate a montré son certificat, signé par `Moulins Root CA`. Windows a cherché cette autorité dans sa liste, ne l'a pas trouvée, et a raccroché sans même donner le nom de Solène. Il a eu raison : c'est exactement ce que l'on attend de lui face à un imposteur.

### Donner confiance, prudemment

Il faut donc installer le certificat de l'autorité. Il est dans le casier, qui est un endroit public et mal famé. Vous connaissez la procédure depuis le chapitre 17 : on prend, puis on **compare l'empreinte**.

{{step:ch19-racine}}

Solène téléphone au moulin et lit la suite de caractères. À l'autre bout, on regarde l'original :

{{step:ch19-empreinte}}

Quarante caractères d'un côté, les mêmes de l'autre : seuls les deux-points changent. (Chez vous, la valeur sera différente, mais égale **des deux côtés** : c'est tout ce qui compte.)

::: warning
`Cert:\LocalMachine\Root` est le magasin des **autorités de confiance** de Windows. Ce que l'on y dépose peut signer n'importe quel site, n'importe quel serveur, et Windows y croira. N'y mettez jamais un certificat trouvé dans un courriel, et comparez toujours l'empreinte par un autre canal. Le téléphone fait très bien l'affaire.
:::

### Décrocher

Une dernière chose. On indique à Windows ce qui doit passer par le tunnel :

{{step:ch19-route}}

`ECOUTE` tend l'oreille, et l'on compose :

{{step:ch19-ecoute}}

{{step:ch19-connexion}}

*Successfully connected to Moulins.* Au travail :

{{step:ch19-pings}}

Solène peut saisir ses quarante sacs. Pendant ce temps, voyons ce que l'espion a récolté :

{{step:ch19-lecture}}

Deux messages `ikev2_init` sur le port 500, puis le déménagement sur 4500 : le NAT de l'hôtel a été détecté, comme au chapitre 16. Mais au lieu des deux `ikev2_auth` habituels, il y en a **dix**. Ce sont les questions et réponses d'EAP : « voici mon certificat », « votre nom ? », « solene », « voici un défi », « voici ma réponse », « et voici la preuve que je connais aussi votre mot de passe », « parfait ». L'espion en compte dix. Il n'en lit aucun.

### Une adresse prêtée, et une fourche

{{step:ch19-adresse}}

Un adaptateur de plus, `PPP adapter Moulins`, avec l'adresse `10.99.0.10`. Pour le moulin, Solène n'est plus dans une chambre d'hôtel : elle est `10.99.0.10`.

Reste cette histoire de *split tunneling*. Regardez les routes :

{{step:ch19-routes}}

Deux chemins. Ce qui va vers `10.10.0.0/24` prend `Moulins`, donc le tunnel. Tout le reste, `0.0.0.0/0`, sort par `Ethernet 0`, directement chez l'opérateur de l'hôtel :

{{step:ch19-internet}}

On appelle cela le **tunnel partagé** (*split tunneling*). Le contraire est le **tunnel complet** (*full tunnel*) : tout passe par Tréval, même la météo.

<figure><img src="figures/partage-ou-complet.svg" alt="En tunnel partagé, le trafic d'Internet sort directement ; en tunnel complet, il passe par Tréval"/><figcaption>Une fourche, ou un seul chemin</figcaption></figure>

| | Tunnel partagé | Tunnel complet |
|---|---|---|
| La ligne de Tréval | ne porte que le travail | porte aussi les vidéos du soir |
| Le reste du trafic | visible de l'hôtel, comme avant | protégé jusqu'à Tréval |
| Le filtrage de l'entreprise | ne voit que le travail | voit tout |
| Le portable | a un pied dans chaque réseau | n'en a qu'un |

Aucun des deux n'est « le bon ». Le premier est économe, le second est prudent. Nous les essaierons tous les deux d'ici la fin de la partie.

### Vu de Tréval : enfin des noms

Souvenez-vous de la fin du chapitre 16. Avec une clé partagée, tout le monde avait le même visage. Et maintenant ?

{{step:ch19-passerelle}}

`eap-user: solene`. Et le journal en garde la trace :

{{step:ch19-journal}}

Une seule ligne, mais quelle ligne ! **Qui** : `user="solene"`. **D'où** : `remip=203.0.113.6`, l'hôtel. **Quand** : la date et l'heure. **Avec quelle adresse** : `assignip=10.99.0.10`.

::: info
Ce dernier champ est précieux. Dans tous les autres journaux du moulin, celui du serveur Web par exemple, Solène s'appellera `10.99.0.10`. Sans cette ligne, impossible de remonter de l'adresse à la personne. Si votre métier est l'audit, vous venez de trouver l'une des premières choses à demander.
:::

Et quand on se trompe de mot de passe ?

{{step:ch19-raccrocher}}

{{step:ch19-faux-mot}}

`691` : cette fois, c'est bien le mot de passe. À Tréval :

{{step:ch19-faux-journal}}

Deux refus venus de l'hôtel. Le premier est notre tout premier essai, celui des recettes (`peer SA proposal not match local policy`). Le second dit `EAP authentication failed`, et il donne un nom : `eapuser="solene"`. Un refus isolé, c'est une faute de frappe. Deux cents refus en une nuit, avec deux cents noms différents, c'est quelqu'un qui essaie les poignées de porte.

### Exercice : « je ne travaille plus ici »

Une rumeur circule : Solène aurait démissionné ce matin. Vous n'avez pas le temps de vérifier, il faut fermer son accès **maintenant**. Elle est connectée en ce moment même :

{{step:ch19-exo-coulisses}}

Gaspard vous a devancé, tout fier :

{{step:ch19-exo-fermer}}

1. « Voilà, c'est fermé ! » Est-ce exact ? Comment le vérifiez-vous, depuis le portable ?
2. Expliquez ce que vous observez.
3. Terminez le travail, et prouvez-le.
4. Combien de temps a-t-elle été connectée cette fois-ci, et combien d'octets ont circulé ? Trouvez la ligne du journal qui répond.
5. La rumeur était fausse : Solène a simplement changé de coiffure. Rendez-lui son accès, avec un mot de passe neuf.

#### Correction

**1.** Non :

{{step:ch19-exo-toujours}}

**2.** Le compte ne sert qu'à **entrer**. Une fois la porte franchie, plus personne ne redemande le mot de passe : la phase 1 est montée, les clés sont là, et elles vivent leur vie. C'est la même leçon qu'au chapitre 18, où la révocation d'un certificat ne coupait pas un tunnel déjà debout. Sans autre geste, Solène serait restée connectée jusqu'à l'expiration de la phase 1, c'est-à-dire une journée.

**3.** On regarde qui est là, et l'on coupe **sa** ligne, `VPN-NOMADES_0`, et pas celle des autres :

{{step:ch19-exo-couper}}

La seconde liste est vide. Et du côté du portable :

{{step:ch19-exo-refuse}}

Le `ping` ne passe plus, et l'on ne revient pas : `691`.

::: remember
Fermer un accès, c'est **deux** gestes : désactiver le compte, **puis** couper les sessions ouvertes. Dans cet ordre. L'inverse laisse au client le temps de se reconnecter entre les deux.
:::

**4.** On cherche les `tunnel-down` :

{{step:ch19-exo-journal}}

La dernière ligne : `duration=60`, soixante secondes, et `sentbyte`, `rcvdbyte` pour les octets. La ligne du dessus est la fin de la première session, celle des quarante sacs.

**5.** Un mot de passe neuf, puis le compte rouvert :

{{step:ch19-exo-retablir}}

{{step:ch19-exo-verifier}}

::: summary
- Windows a un client IKEv2 **intégré** : `Add-VpnConnection`, puis `rasdial`. Rien à installer.
- En IKEv2, chacun se présente à sa façon : la passerelle par **certificat**, la personne par **EAP** (nom et mot de passe).
- La passerelle se présente en premier : c'est son certificat qui protège le mot de passe.
- `13868` : pas de recette commune. `13801` : le certificat de la passerelle n'inspire pas confiance. `691` : le nom ou le mot de passe.
- Les réglages par défaut de Windows sont anciens : fixez les vôtres avec `Set-VpnConnectionIPsecConfiguration`.
- L'autorité va dans le magasin `Root` de la **machine**, après comparaison de l'empreinte.
- **Tunnel partagé** ou **tunnel complet** : un choix entre l'économie et la prudence.
- Un compte par personne : le journal dit qui, d'où, quand, et avec quelle adresse.
- Désactiver un compte ne coupe pas une session ouverte. Deux gestes : le compte, puis la session.
:::
