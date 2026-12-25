## Un tunnel par certificats

Vous vous souvenez de `Froment-Dore-2406` ? C'est la clé pré-partagée du tunnel entre Tréval et Kermaric. Elle a bien servi, au chapitre 8, au chapitre 12, un peu partout. Elle est écrite en clair dans la configuration d'un routeur, dans votre cahier, dans deux fichiers de sauvegarde, et je crois l'avoir aperçue sur un pense-bête, au moulin, à côté du numéro du boulanger.

Aujourd'hui, elle prend sa retraite.

Le programme de ce chapitre tient en trois verbes : **remplacer** la clé par des certificats, **annuler** un certificat, et **renouveler** celui que l'on vient d'annuler. Le premier se fait une fois. Les deux autres sont ceux que l'on découvre, d'habitude, un mauvais jour.

### Avant tout, une liste noire

Au chapitre précédent, notre règlement a écrit une adresse dans chaque certificat : `http://203.0.113.22/moulins.crl`. À cette adresse, pour l'instant, il n'y a rien du tout.

Une **CRL** (*Certificate Revocation List*) est la liste des cartes annulées. L'autorité la rédige, la signe, la date, et la publie à un endroit accessible à tous. Avant de faire confiance à un certificat, on va lire la liste ; si le numéro de série s'y trouve, on claque la porte.

::: question
Pourquoi ne pas simplement effacer le mauvais certificat ?
:::

Parce qu'il n'est plus chez vous ! Une copie se promène sur une clé USB, et elle restera mathématiquement valable jusqu'en 2029. Vous ne pouvez pas la détruire. Vous pouvez seulement prévenir tout le monde qu'il ne faut plus la croire. C'est exactement comme une carte bancaire volée : la banque ne récupère pas la carte, elle fait opposition.

Il faut un serveur Web pour l'afficher. `SRV-EXTRANET` en a un, endormi depuis toujours :

{{step:ch18-site-crl}}

L'autorité rédige sa première liste, qui est vide, et c'est une bonne nouvelle :

{{step:ch18-crl}}

Deux détails importants dans ces quelques lignes.

- `nextUpdate` : la liste est valable **sept jours**. Au-delà, un correspondant strict la considère comme périmée, et refuse **tout le monde**. Une liste noire qui n'est plus tenue à jour ne prouve plus rien.
- La conversion en **DER**, la forme binaire. Les équipements réseau attendent ce format-là quand ils téléchargent une CRL par HTTP ; c'est ce que demande la norme.

Sept jours, cela veut dire qu'il faut recommencer chaque semaine, toute la vie de l'entreprise. Vous êtes en train de vous dire que vous y penserez. Non. Personne n'y pense. Donnons ce travail à quelqu'un qui n'oublie jamais. D'abord, une clé SSH pour que le script puisse entrer sans mot de passe :

{{step:ch18-ssh}}

Le script, ensuite, qui rédige, convertit, et publie :

{{step:ch18-script}}

Et le rendez-vous, chaque nuit à trois heures :

{{step:ch18-cron}}

Une nouvelle liste **chaque nuit**, valable **sept jours**. Il faudrait donc sept pannes d'affilée pour que la liste se périme. Cette marge n'est pas un luxe, c'est le temps de revenir de vacances.

::: warning
C'est la première chose qui cassera. Dans six mois, quelqu'un éteindra le serveur Web « parce qu'il ne sert à rien », et une semaine plus tard, tous les tunnels stricts tomberont en même temps, sans que personne n'ait touché à un VPN. Écrivez-le quelque part, en rouge.
:::

### Tréval change de papiers

Commençons par le FortiGate. Il nous faut deux choses : dire quel certificat il présente, et dire **qui** il accepte en face.

{{step:ch18-fgt-pair}}

Le premier objet, le `user peer`, est celui que l'on oublie. Il dit : « le correspondant de ce tunnel doit présenter un certificat signé par `CA_Cert_1`, **et** au nom de `203.0.113.10` ».

::: question
Signé par notre autorité, ce n'est pas suffisant ?
:::

Avec `peertype any`, si, cela suffirait. Et c'est là le piège ! La passerelle de Brézac possède un certificat signé par la même autorité. Demain, le portable d'un commercial en aura peut-être un aussi. Tous seraient acceptés à la porte de Kermaric. Rappelez-vous la fin du chapitre précédent : l'identité d'abord, l'autorisation ensuite. Le `user peer` est notre autorisation.

{{step:ch18-fgt-lire}}

La vieille clé est encore là, mais elle ne sert plus à rien : `authmethod signature` a pris sa place. Nous ferons le ménage quand tout marchera, pas avant.

Que se passe-t-il si l'on s'arrête en chemin ?

{{step:ch18-cisco-relancer}}

{{step:ch18-moitie}}

Un côté montre une carte d'identité, l'autre attend un mot de passe. Aucune des deux méthodes n'est mauvaise, mais elles ne parlent pas de la même chose. Un changement de méthode d'authentification **coupe** le tunnel tant que les deux côtés n'ont pas basculé : prévoyez une fenêtre, prévenez les gens, et gardez un autre chemin pour administrer la machine d'en face.

### Kermaric change aussi

{{step:ch18-cisco-profil}}

Quatre lignes disparaissent ou changent dans le profil du chapitre 8 :

- `authentication local rsa-sig` : je me présente avec une signature ;
- `authentication remote rsa-sig` : j'exige la même chose en face ;
- plus de `keyring` : il n'y a plus de clé partagée à chercher ;
- `pki trustpoint MOULINS` : pour signer et pour vérifier, sers-toi de **ce** point de confiance. Si vous ne le précisez pas, le routeur accepte tous ceux qu'il connaît, y compris ceux que le fabricant a installés pour ses propres besoins.

Et la ligne `match identity remote address 203.0.113.2` ? Elle n'a pas bougé, et elle joue ici le rôle du `user peer` : ce profil ne vaut que pour le correspondant qui se présente sous cette adresse.

Notez ce que nous n'avons **pas** touché : ni les propositions, ni la PFS, ni les sélecteurs, ni les routes, ni les politiques. L'authentification est une pièce à part du moteur. On la change sans démonter le reste.

On écoute, et on essaie :

{{step:ch18-ecoute}}

{{step:ch18-pings}}

Il ne se passe rien de spectaculaire, et c'est bien le but. Le routeur confirme :

{{step:ch18-cisco-sa}}

`Auth sign: RSA, Auth verify: RSA`. Au chapitre 8, au même endroit, il y avait `PSK` deux fois.

### Ce qui a changé sur le fil

{{step:ch18-lecture}}

Toujours quatre messages : IKEv2 n'en demande pas un de plus. Mais regardez les tailles. Au chapitre 8, les deux `ikev2_auth` faisaient environ 250 octets. Les voici à plus de **1 200**, parce que chacun transporte maintenant un certificat complet et une signature.

::: info
Avec une clé de 4 096 bits et une autorité intermédiaire, ce message dépasse allègrement 1 500 octets, et il faut le couper en morceaux. Or certaines box jettent les fragments UDP. Résultat : `ikev2_init` passe, `ikev2_auth` disparaît, et cela ressemble à s'y méprendre au port 4500 bloqué du chapitre 16. IKEv2 a appris à découper **lui-même** ses messages pour éviter cela (RFC 7383, la « fragmentation IKE »). Si un tunnel marchait avec une clé et ne marche plus avec un certificat, pensez-y en premier.
:::

Et le certificat de Tréval, l'espion peut-il le lire au passage ? Non : en IKEv2, il voyage dans la partie chiffrée. `v2e`, rien d'autre.

### Le routeur a tenu sa promesse

Nous avions écrit `revocation-check crl`. A-t-il vraiment vérifié ?

{{step:ch18-cisco-crl}}

{{step:ch18-nginx}}

Les deux bouts de l'histoire. Pendant la négociation, au moment où il a reçu le certificat du FortiGate, le routeur a lu l'adresse écrite dedans, a téléchargé la liste, a vérifié sa signature, et n'y a pas trouvé le numéro `1000`. Tout cela entre deux messages, et le journal du serveur Web en garde la trace.

::: info
Vous voyez le cercle vicieux qui guette ? Si la liste était publiée sur un serveur **derrière** le tunnel, il faudrait le tunnel pour lire la liste, et la liste pour monter le tunnel. Une CRL se publie toujours dehors.
:::

Une vérification par acquit de conscience, car nous avons modifié un routeur qui sert à deux tunnels :

{{step:ch18-ancelin}}

Le tunnel avec Ancelin est toujours en clé pré-partagée, et il vit sa vie. Chaque correspondant a sa méthode.

Maintenant seulement, le ménage. Au revoir, `Froment-Dore-2406` :

{{step:ch18-oublier-cle-cisco}}

{{step:ch18-oublier-cle-fgt}}

### Et le FortiGate, il vérifie ?

Non.

Je préfère le dire franchement, parce que l'interface ne le crie pas : un FortiGate n'ira pas lire la liste de lui-même. Il faut la lui déclarer.

{{step:ch18-fgt-crl}}

La première partie donne l'adresse, la deuxième décide de ce que l'on fait quand la liste manque ou se périme. Le réglage d'usine est `ignore` : pas de liste, pas de question. Nous choisissons `revoke`, plus sévère, celui que le routeur de Kermaric applique déjà avec son `revocation-check crl`.

C'est un vrai choix, et il n'a pas de bonne réponse universelle :

| Si la liste est introuvable | Avantage | Inconvénient |
|---|---|---|
| on **laisse passer** | un serveur Web en panne ne coupe pas l'entreprise | un voleur n'a qu'à empêcher la lecture de la liste |
| on **refuse** | la révocation est réelle | le serveur Web devient aussi vital que la passerelle |

Nous avons choisi le refus, avec sept jours de marge. C'est un compromis raisonnable, à condition d'avoir pris au sérieux l'avertissement en rouge.

### La clé USB du marché

Samedi, dix heures. Gaspard vous appelle, et sa voix est un peu trop enjouée.

« Tu te souviens de la sauvegarde complète du FortiGate ? Celle avec la configuration et tout ? Je l'avais mise sur une clé USB, par prudence. Eh bien, je l'ai toujours. Enfin, quelqu'un l'a. Je l'ai perdue au marché. »

Une sauvegarde complète contient la clé privée. Peu importe qui l'a ramassée : cette clé est **compromise**, un point c'est tout. On fait opposition.

{{step:ch18-revoquer}}

Dans le registre, `V` est devenu `R`, avec la date et le motif. Et la nouvelle liste, publiée dans la foulée, contient le numéro `1000`. À Kermaric, on relance le tunnel pour voir la porte claquer :

{{step:ch18-toujours-crl}}

{{step:ch18-toujours}}

La porte n'a pas claqué du tout.

::: question
Mais… il est révoqué ! Le routeur vérifie la liste !
:::

Il vérifie **sa copie** de la liste. Regardez `LastUpdate` : c'est celle d'avant, et `NextUpdate` lui promet qu'elle reste bonne jusqu'à la semaine prochaine. Pourquoi irait-il en chercher une autre ?

Voilà le point faible de toutes les CRL, et il faut le connaître **avant** le jour du marché : entre l'annulation et le moment où tout le monde est au courant, il peut s'écouler toute la durée de vie de la liste. Sept jours de marge contre les pannes, ce sont aussi sept jours de sursis pour le voleur. Il existe un protocole, **OCSP**, où l'on demande « et celui-ci, là, maintenant ? » à chaque connexion. Il est plus réactif, et exige un serveur qui réponde toujours.

En situation d'urgence, on passe donc soi-même sur chaque équipement, et on jette l'ancienne copie :

{{step:ch18-relire-crl}}

{{step:ch18-refuse}}

{{step:ch18-refuse-journal}}

`Certificate chain validation has failed. The certificate (SN: 1000) is revoked`. Un message rare et précieux : complet, exact, avec le numéro de série. Savourez, ils ne sont pas tous comme cela.

::: warning
Remarquez aussi la première commande de cette séquence. Un tunnel **déjà monté** n'est pas coupé par une révocation : on ne redemande pas les papiers de quelqu'un qui est déjà à table. Annuler un certificat empêche la **prochaine** authentification. Pour mettre quelqu'un dehors tout de suite, il faut annuler **et** couper.
:::

### Refaire les papiers

Un certificat révoqué ne se répare pas, et sa clé ne doit plus jamais servir. On en fabrique une **nouvelle** :

{{step:ch18-renouveler}}

{{step:ch18-renouveler-signer}}

{{step:ch18-renouveler-poser}}

{{step:ch18-renouveler-pings}}

Kermaric n'a rien eu à faire. Rien. Pas une ligne de configuration, pas un coup de fil : le nouveau certificat porte le même nom, il est signé par la même autorité, il est accepté. Refaites la même scène avec une clé pré-partagée perdue au marché : il aurait fallu choisir une nouvelle clé, la transmettre par un chemin sûr, et modifier les deux côtés en même temps.

C'est pour ce moment précis que l'on se donne la peine d'installer une autorité.

::: info
Le renouvellement **normal**, celui de 2029, est encore plus doux : on installe le nouveau certificat à côté de l'ancien, quelques semaines avant l'échéance, on change `set certificate`, et l'on supprime l'ancien quand tout va bien. Aucune coupure, aucune urgence, à la seule condition d'y avoir pensé.
:::

### Exercez-vous

Brézac a ses papiers depuis le chapitre précédent, rangés dans `/etc/ipsec.d`. À vous de les lui faire porter.

### Exercice : Brézac, et le doigt de Gaspard

1. Passez le tunnel entre Tréval et Brézac en certificats : le FortiGate d'abord, strongSwan ensuite. Pour ce dernier, trois mots suffisent : `authby=pubkey`, `leftcert` et `rightid`. Et une ligne `: RSA` dans `/etc/ipsec.secrets`.
2. Quand tout marche, Gaspard, plein de remords, tient à vous aider. Il veut « finir de révoquer l'ancien ». Tapez sa contribution sans la commenter :

{{step:ch18-exo-coulisses}}

{{step:ch18-exo-coulisses-fgt}}

Au moulin de Brézac, on relance la machine :

{{step:ch18-exo-panne}}

3. De quel côté vient le refus ? Pour quelle raison ? Prouvez-le.
4. Peut-on « dé-révoquer » ? Réparez, sans fabriquer de nouvelle clé. Avez-vous le droit ?

#### Correction

**1.** Côté Tréval, la même recette que pour Kermaric, avec un second `user peer` et le **nouveau** certificat :

{{step:ch18-exo-fgt}}

Côté Brézac :

{{step:ch18-exo-conf}}

`leftcert` désigne le fichier dans `certs/`, et `: RSA` sa clé privée dans `private/`. `rightid` est le pendant du `user peer` : c'est le nom complet que le certificat d'en face doit porter. Les étoiles acceptent n'importe quelle valeur, mais l'organisation et l'adresse sont exigées.

{{step:ch18-exo-monter}}

`authentication of … with RSA signature successful`, dans les deux sens.

**3.** Le message `received AUTHENTICATION_FAILED` dit que c'est **l'autre côté** qui a refusé : Brézac a présenté ses papiers, Tréval les a rejetés. Par politesse, ou par prudence, on ne donne jamais la raison à celui que l'on refuse. Il faut donc aller la lire à la source, dans le journal du FortiGate :

{{step:ch18-exo-journal}}

`vpntunnel="VPN-BREZAC"`, et tout à la fin de la ligne, `Certificate revoked`. Reste à savoir lequel, et le registre de l'autorité répond :

{{step:ch18-exo-registre}}

`1002`, révoqué : le certificat de Brézac. Gaspard voulait annuler celui du FortiGate, il s'est trompé de numéro. Et comme le FortiGate a relu la liste, il applique la consigne à la lettre.

**4.** Non, on ne ressuscite pas un certificat. Les correspondants qui ont lu la liste ont peut-être déjà pris leurs dispositions, et une annulation que l'on peut annuler ne vaudrait plus rien. On en délivre un **nouveau**.

En revanche, la **clé** de Brézac n'a jamais fui : seul son numéro a été annulé, par erreur. Nous avons donc le droit de signer une deuxième fois la même demande, `demande-2.csr`, que nous avions gardée :

{{step:ch18-exo-refaire}}

{{step:ch18-exo-installer}}

{{step:ch18-exo-verifier}}

Un registre de cinq lignes, deux annulées, trois valides. Si la clé avait fui, il aurait fallu tout reprendre depuis `openssl req`. Retenez la différence : on renouvelle un **certificat** quand on a perdu confiance dans le papier, on change la **clé** quand on a perdu confiance dans le secret.

::: summary
- Passer aux certificats ne change **que** l'authentification : `authmethod signature` chez Fortinet, `rsa-sig` et `pki trustpoint` chez Cisco, `authby=pubkey` chez strongSwan.
- « Signé par mon autorité » ne suffit pas : exigez aussi le **nom** (`user peer`, `match identity`, `rightid`).
- Les messages `ikev2_auth` grossissent beaucoup : gare aux fragments.
- Une **CRL** est une liste signée et datée des certificats annulés. Elle se publie dehors, en DER, automatiquement, avec de la marge.
- Cisco la télécharge à l'adresse écrite dans le certificat ; le FortiGate attend qu'on la lui déclare.
- Une révocation n'est vue qu'à la lecture de la **prochaine** liste, et ne coupe pas un tunnel déjà monté.
- `AUTHENTICATION_FAILED` reçu : la raison est dans le journal de l'**autre** côté.
- Clé compromise : nouvelle clé. Certificat annulé par erreur : nouvelle signature.
:::

Deux tunnels sur quatre n'ont plus aucun secret partagé. Et surtout, le FortiGate possède désormais un certificat que n'importe quel client, même un portable sous Windows au fond d'un hôtel, peut vérifier. Solène attend depuis deux chapitres. Allons la chercher.
