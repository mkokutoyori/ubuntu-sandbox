## Yannick, la chambre d'à côté

Chambre 14. Yannick, son verre de cidre, son portable sous Linux. Il a vu Solène saisir ses commandes au bord de la fenêtre, et il est un peu vexé. Il était le premier à demander.

Son cas a l'air plus simple que le précédent : vous connaissez strongSwan depuis le chapitre 11, le guichet de Tréval est ouvert, son compte existe. Il y a pourtant une question nouvelle, et elle est sérieuse : Solène est **déjà connectée**, depuis le **même hôtel**, derrière la **même adresse publique**.

{{step:ch20-solene}}

Tréval va-t-il les confondre ?

### Le même guichet, un autre client

D'abord, la confiance. Le certificat de l'autorité, et son empreinte, que Yannick compare avec celle que Solène a notée hier soir sur le menu du restaurant :

{{step:ch20-racine}}

Le dossier est celui du chapitre 18 : `/etc/ipsec.d/cacerts`. strongSwan y cherche les autorités auxquelles il a le droit de croire.

Ensuite, la connexion :

{{step:ch20-conf}}

Rapprochez-la de celle de Brézac, au chapitre 11. Voici ce qui change quand on passe d'un bâtiment à une personne :

| La ligne | Ce qu'elle dit | Pourquoi |
|---|---|---|
| `left=%defaultroute` | « mon adresse, c'est celle que j'ai en ce moment » | un nomade en change tous les soirs |
| `leftsourceip=%config` | « prêtez-moi une adresse » | le pendant du `mode-cfg` de Tréval |
| `leftauth=eap-mschapv2` | « moi, je me présente par mot de passe » | EAP, comme Solène |
| `eap_identity=yannick` | « et je m'appelle… » | le nom du compte |
| `rightauth=pubkey` | « vous, par certificat » | on ne donne pas son mot de passe à n'importe qui |
| `rightid="C=FR, … CN=203.0.113.2"` | « et précisément **ce** certificat-là » | sinon, celui de Kermaric ferait l'affaire |

::: warning
La dernière ligne est celle que tout le monde oublie. Le certificat de Kermaric est signé par la même autorité, il est parfaitement valable. Sans `rightid`, quiconque possède **un** certificat des Moulins pourrait se faire passer pour Tréval, et récolter les mots de passe.
:::

Le mot de passe est dans `/etc/ipsec.secrets`, lisible par `root` seul. Retenez bien qu'il est **là**, en clair, sur un portable qui voyage. Nous en reparlerons dans quinze jours, quand il aura pris le train.

{{step:ch20-monter}}

Quelle bavarde, cette commande ! Relisons-la avec la figure du chapitre précédent en tête :

1. `received end entity cert` puis `using trusted ca certificate` : Tréval montre son certificat, Yannick remonte jusqu'à la racine.
2. `authentication of '… CN=203.0.113.2' with RSA signature successful` : Tréval possède bien la clé qui va avec. **Seulement maintenant**, Yannick accepte de parler.
3. `server requested EAP_IDENTITY`, `EAP_MSCHAPV2` : le nom, puis le défi.
4. `authentication … with EAP` : chacun des deux prouve qu'il est bien la personne de la conversation précédente, et pas quelqu'un qui se serait glissé au milieu.
5. `installing DNS server`, `installing new virtual IP 10.99.0.11` : les cadeaux de bienvenue.
6. `CHILD_SA … 10.99.0.11/32 === 10.10.0.0/24` : la phase 2. Elle ne transporte que **son** adresse à lui.

::: info
`certificate status is not available` : strongSwan aurait aimé consulter la liste de révocation, et n'y est pas parvenu : il lui faut pour cela un greffon capable de télécharger, qui n'est pas toujours installé. Il continue quand même. Pour qu'il s'arrête, il existe un réglage, `strictcrlpolicy=yes`. À n'activer que si votre liste est publiée de façon irréprochable, sinon plus personne ne rentre.
:::

{{step:ch20-commandes}}

*Moulins de Tréval, commandes de farine.* Yannick commande une seconde bolée.

### Deux dans la même chambre

Et Solène ?

{{step:ch20-solene-encore}}

Toujours là. Personne n'a été éjecté. Demandons au FortiGate comment il s'y retrouve :

{{step:ch20-passerelles}}

Lisez les deux dernières fiches. `VPN-NOMADES_0` et `VPN-NOMADES_1`. **La même** adresse, `203.0.113.6`, mais deux ports : `4500` pour Solène, `1025` pour Yannick. D'où sort ce `1025` ? Du carnet de la box :

{{step:ch20-carnet}}

Les deux portables sont partis du port 4500. La box a laissé le sien à Solène, arrivée la première, et en a trouvé un autre pour Yannick. C'est le mécanisme du chapitre 16, avec un locataire de plus.

::: remember
Derrière un NAT, un nomade n'est pas une adresse : c'est une adresse **et un port**. Voilà pourquoi NAT-T était indispensable. Avec de l'ESP nu, sans ports, un seul client par hôtel aurait pu travailler. Le deuxième aurait décroché le téléphone du premier.
:::

### Où vont mes paquets ?

{{step:ch20-adresse}}

L'adresse prêtée, `10.99.0.11`, est posée sur `eth0`, à côté de celle de l'hôtel. La route vers Tréval est dans la fameuse table **220**. Et `resolv.conf` a changé, avec un petit mot de l'auteur : `# by strongSwan`.

Le reste du monde, lui, n'est pas concerné :

{{step:ch20-dehors}}

{{step:ch20-ailleurs}}

Le premier est un tunnel partagé, comme chez Solène. Le second est plus intéressant. Yannick essaie de joindre le bureau de Kermaric, `10.20.0.10`, et l'opérateur lui répond qu'il ne connaît pas. Pourtant Tréval, lui, sait aller à Kermaric !

::: question
Pourquoi Yannick ne peut-il pas y aller **à travers** Tréval ?
:::

Parce que rien ne l'y autorise, à trois endroits. `rightsubnet=10.10.0.0/24` dit à son portable de n'envoyer que Tréval dans le tunnel. La politique 60 ne laisse passer que vers `NET-TREVAL`. Et le tunnel de Kermaric ne transporte pas `10.99.0.0/24`. Il faudrait ouvrir les trois. On appelle ce montage *hub and spoke* (« moyeu et rayons »), et c'est une bonne chose qu'il ne se produise pas tout seul.

### Des noms plutôt que des numéros

`http://10.10.0.20/`, c'est bien. `http://commandes.moulins.example/`, c'est mieux : Solène peut le lire à voix haute. Le FortiGate annonce déjà un serveur de noms à ses nomades, `10.10.0.20`. Encore faut-il qu'il existe. Installons-le :

{{step:ch20-dns-serveur}}

Trois noms, une adresse. Aucun changement sur les portables :

{{step:ch20-dns-client}}

{{step:ch20-dns-windows}}

::: info
Un détail à surveiller : pendant que le tunnel est monté, le portable de Yannick pose **toutes** ses questions de noms à Tréval, même « où est mon site de cinéma ? ». Notre petit serveur ne connaît que les Moulins. En vrai, on lui apprend à transmettre les autres questions (un *forwarder*), ou l'on configure le portable pour ne lui demander que `moulins.example`. Et si le tunnel tombe brutalement, vérifiez que l'ancien `resolv.conf` est revenu : « le Wi-Fi est en panne » cache souvent cela.
:::

### À chacun ses portes

La comptabilité s'installe sur le serveur, sur le port 8080 :

{{step:ch20-compta}}

Solène en a besoin. Yannick, non. Or les deux arrivent par la même interface, avec des adresses tirées au sort. Comment les distinguer ? Par leur **nom**, puisque le FortiGate le connaît :

{{step:ch20-droits}}

La politique 61 porte une ligne que nous n'avions jamais utilisée : `set groups "GRP-COMPTA"`. Elle ne s'applique qu'aux membres de ce groupe, quelle que soit leur adresse du jour.

{{step:ch20-droits-solene}}

Regardez bien : le premier essai **échoue**. Solène est membre du groupe depuis dix secondes, mais le FortiGate a noté ses groupes au moment où elle est **entrée**. Elle raccroche, elle recompose, et la porte s'ouvre.

{{step:ch20-droits-yannick}}

`refuse`. Même hôtel, même tunnel, même serveur, et pas les mêmes droits.

::: remember
Un VPN d'accès distant répond à deux questions distinctes. « Qui êtes-vous ? » se règle à l'entrée, avec EAP. « Où avez-vous le droit d'aller ? » se règle dans les **politiques**, par groupe. Beaucoup d'entreprises soignent la première et oublient la seconde : tous les nomades voient alors tout le réseau.
:::

### Exercice : « ça marche pour elle, pas pour moi »

Yannick raccroche pour la nuit :

{{step:ch20-exo-raccrocher}}

Pendant la soirée, Gaspard a « fait un peu de ménage » à Tréval :

{{step:ch20-exo-coulisses}}

Au matin, Solène travaille déjà. Et Yannick :

{{step:ch20-exo-panne}}

1. Le mot de passe est-il en cause ? Justifiez avec une ligne de la sortie.
2. Traduisez `INTERNAL_ADDRESS_FAILURE`. Que cherche-t-on, et chez qui ?
3. Pourquoi Solène n'est-elle pas gênée ?
4. Réparez, vérifiez, et assurez-vous de n'avoir dérangé personne.

#### Correction

**1.** Non : `EAP-MS-CHAPv2 succeeded`. L'authentification est passée. La panne vient **après**.

**2.** « Échec d'adresse interne » : Yannick demande une adresse, et le guichet n'en a plus à prêter. On regarde donc la **plage**, à Tréval :

{{step:ch20-exo-plage}}

De `10.99.0.10` à `10.99.0.10`. Une plage d'une seule adresse, et Solène l'occupe. Gaspard a confondu la fin avec le début.

**3.** Elle est arrivée la première. C'est d'ailleurs la signature de cette panne : elle frappe les **derniers** arrivés, et elle guérit toute seule quand quelqu'un s'en va. On la voit surtout le lundi matin, dans les entreprises qui ont embauché sans agrandir la plage.

**4.**

{{step:ch20-exo-reparer}}

{{step:ch20-exo-verifier}}

{{step:ch20-exo-solene}}

Solène n'a rien remarqué : modifier la plage ne coupe pas ceux qui ont déjà leur adresse.

::: summary
- Un client strongSwan nomade : `left=%defaultroute`, `leftsourceip=%config`, `leftauth=eap-mschapv2`, `rightauth=pubkey`.
- **`rightid`** n'est pas facultatif : sans lui, tout certificat de votre autorité peut se faire passer pour la passerelle.
- Derrière un NAT, deux clients se distinguent par le **port** : c'est NAT-T qui rend la chose possible.
- La passerelle prête l'adresse et annonce le **serveur de noms**. Surveillez `/etc/resolv.conf`.
- Atteindre un autre site **à travers** la passerelle demande trois autorisations : le sélecteur du client, la politique, et l'autre tunnel.
- Les **droits** se règlent par groupe, dans les politiques. Un changement de groupe ne vaut qu'à la prochaine connexion.
- `INTERNAL_ADDRESS_FAILURE` : la plage est épuisée. Les derniers arrivés trinquent.
:::
