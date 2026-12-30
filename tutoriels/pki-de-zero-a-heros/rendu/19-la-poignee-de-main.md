## La poignée de main

Entre le moment où vous tapez `https://` et celui où la page s'affiche, deux machines qui ne se sont jamais vues se mettent d'accord sur tout, vérifient une identité, et se fabriquent un secret. Cela prend un aller-retour. Regardons-le au ralenti.

### Au ralenti

Sur `PC-CLIENT`, `curl -v` raconte ce qu'il fait :

```console
root@pc-client:~/achats# curl -v -o /dev/null -s https://boutique.combelune.example/ 2>&1 | grep -E "^\* (TLSv|SSL conn|ALPN| subject| issuer| SSL cert)"
* TLSv1.3 (OUT), TLS handshake, Client hello (1):
* TLSv1.3 (IN), TLS handshake, Server hello (2):
* TLSv1.3 (IN), TLS handshake, Encrypted Extensions (8):
* TLSv1.3 (IN), TLS handshake, Certificate (11):
* TLSv1.3 (IN), TLS handshake, CERT verify (15):
* TLSv1.3 (IN), TLS handshake, Finished (20):
* TLSv1.3 (OUT), TLS change cipher, Change cipher spec (1):
* TLSv1.3 (OUT), TLS handshake, Finished (20):
* SSL connection using TLSv1.3 / TLS_AES_256_GCM_SHA384
*  subject: C=FR; O=Fruitiere de Combelune; CN=boutique.combelune.example
*  issuer: C=FR; O=Fruitiere de Combelune; CN=Combelune Emettrice E1
*  SSL certificate verify ok.
* TLSv1.3 (IN), TLS handshake, Newsession Ticket (4):
```

`(OUT)` : le client envoie. `(IN)` : il reçoit. Traduisons :

1. **Client Hello.** « Bonjour. Je voudrais parler à `boutique.combelune.example`. Voici les versions et les algorithmes que je connais. Et voici déjà ma moitié du Diffie-Hellman, pour gagner du temps. »
2. **Server Hello.** « Prenons TLS 1.3 et cet algorithme-ci. Voici ma moitié. » À cet instant, les deux côtés peuvent calculer le même secret, comme Inès et Anselme au chapitre 4. **Tout ce qui suit est chiffré.**
3. **Encrypted Extensions.** Quelques détails.
4. **Certificate.** « Voici mon certificat, et celui de mon émettrice. »
5. **CERT verify.** « Et voici la preuve que j'ai la clé privée qui va avec. »
6. **Finished**, des deux côtés. « Voici une empreinte de toute notre conversation. Si quelqu'un l'a modifiée en route, nos empreintes diffèrent. »

<figure><img src="figures/poignee.svg" alt="Les messages de TLS 1.3 : Client Hello, Server Hello, puis certificat, preuve et Finished chiffrés"/><figcaption>TLS 1.3 : un aller-retour, et tout est chiffré à partir du deuxième message</figcaption></figure>

Le message 5 est le plus important, et le moins connu. Le certificat, à l'étape 4, est **public** : le Faussaire peut télécharger le nôtre et le présenter. Ce qu'il ne peut pas faire, c'est le message 5, une signature calculée sur *cette* conversation, avec la clé privée de la boutique. Un certificat sans sa clé, c'est une carte d'identité trouvée par terre.

::: question
Et si le Faussaire enregistrait une ancienne conversation, pour rejouer la preuve ?
:::

Le Client Hello et le Server Hello contiennent chacun un nombre tiré au hasard. La signature porte sur eux aussi. La preuve d'hier ne vaut rien pour la conversation d'aujourd'hui.

La dernière ligne, `Newsession Ticket`, arrive après la poignée de main : c'est un ticket de vestiaire, qui permettra au client de revenir plus vite.

### Les choix qui ont été faits

```console
root@pc-client:~/achats# openssl s_client -connect boutique.combelune.example:443 -servername boutique.combelune.example -brief < /dev/null
CONNECTION ESTABLISHED
Protocol version: TLSv1.3
Ciphersuite: TLS_AES_256_GCM_SHA384
Peer certificate: C = FR, O = Fruitiere de Combelune, CN = boutique.combelune.example
Hash used: SHA256
Signature type: ECDSA
Verification: OK
Server Temp Key: X25519, 253 bits
DONE
```

- `TLS_AES_256_GCM_SHA384` : l'algorithme qui chiffre la conversation. Vous reconnaissez AES et SHA-384.
- `Signature type: ECDSA` : la clé de la boutique est une courbe elliptique.
- `Server Temp Key: X25519` : la courbe du Diffie-Hellman. `Temp` pour *temporaire*. Elle est jetée à la fin.

Ce dernier mot a une grande conséquence. Le secret de la conversation ne dépend **pas** de la clé privée du certificat, qui ne sert qu'à signer. Si quelqu'un enregistre tout le trafic pendant un an, puis vole la clé de la boutique, il ne pourra rien déchiffrer du passé. On appelle cela la **confidentialité persistante** (*forward secrecy*).

### L'ancienne façon

TLS 1.2 date de 2008, et on le rencontre encore :

```console
root@pc-client:~/achats# openssl s_client -connect boutique.combelune.example:443 -servername boutique.combelune.example -tls1_2 -brief < /dev/null
CONNECTION ESTABLISHED
Protocol version: TLSv1.2
Ciphersuite: ECDHE-ECDSA-AES256-GCM-SHA384
Peer certificate: C = FR, O = Fruitiere de Combelune, CN = boutique.combelune.example
Hash used: SHA256
Signature type: ECDSA
Verification: OK
Supported Elliptic Curve Point Formats: uncompressed:ansiX962_compressed_prime:ansiX962_compressed_char2
Server Temp Key: X25519, 253 bits
DONE
```

L'algorithme s'appelle maintenant `ECDHE-ECDSA-AES256-GCM-SHA384`, et il se lit de gauche à droite : échange de clés, type de signature, chiffrement, hachage. En TLS 1.3, les deux premiers ne sont plus dans le nom, car ils se négocient à part, et il ne reste qu'une poignée de combinaisons, toutes bonnes.

Mais la vraie différence se voit d'ailleurs.

### Ce que voit le curieux

Mettons un espion sur le chemin. Sur `SRV-WEB`, on enregistre tout ce qui passe :

```console
root@srv-web:~/tls# tcpdump -i eth0 -w /tmp/visite.pcap port 443 > /dev/null 2>&1 &
[1] 438
```

Le client fait deux visites, une en TLS 1.3, une en TLS 1.2 :

```console
root@pc-client:~/achats# curl -s --tlsv1.3 -o /dev/null https://boutique.combelune.example/
root@pc-client:~/achats# curl -s --tls-max 1.2 -o /dev/null https://boutique.combelune.example/
root@pc-client:~/achats# echo fini
fini
```

Et cherchons, dans l'enregistrement, tout ce qui se lit à l'œil nu :

```console
root@srv-web:~/tls# kill %1
root@srv-web:~/tls# strings -n 12 /tmp/visite.pcap | sort | uniq -c | grep -i combelune
      1 *http://pki.combelune.example/racin
      1 *http://pki.combelune.example/racine-r1.crl0
      1 -http://pki.combelune.example/emettrice-e1.crl0@
      1 -http://pki.combelune.example/emettrice-e1.crt0>
      1 Combelune Emettrice E10
      1 Combelune Emettrice E10v0
      1 Combelune Racine R10
      3 Fruitiere de Combelune1
      1 Fruitiere de Combelune1#0!
      3 boutique.combelune.example
      1 boutique.combelune.example0Y0
      1 http://ocsp.combelune.example/09
      1 srv-web.combelune.example0
[1]+  Done                    tcpdump -i eth0 -w /tmp/visite.pcap port 443 > /dev/null 2>&1
```

Tiens, tiens. Les certificats entiers sont là, avec les noms de l'autorité, ses adresses, et même `srv-web.combelune.example`, notre petit nom interne. Tout cela vient de la visite en **TLS 1.2**, où le certificat voyage en clair. Il n'y en a qu'un exemplaire de chaque : la visite en TLS 1.3, elle, n'a rien laissé voir.

Rien, sauf une chose. Le nom `boutique.combelune.example` apparaît seul, plusieurs fois : c'est le **SNI**, le nom que le client demande dans son tout premier message, avant d'avoir de quoi chiffrer. En TLS 1.3 aussi. L'espion ne sait pas ce que vous avez acheté, mais il sait dans quelle boutique.

::: info
Une extension récente, *Encrypted Client Hello*, chiffre aussi ce nom. Elle est déployée par quelques grands hébergeurs, et elle n'existe pas dans le simulateur.
:::

::: summary
- TLS 1.3 tient en un aller-retour : bonjour, bonjour, certificat, preuve, terminé.
- Le certificat est public. La **preuve**, c'est la signature de la conversation avec la clé privée.
- Le secret vient d'un Diffie-Hellman jetable : voler la clé demain ne déchiffre pas le trafic d'hier.
- En TLS 1.2 le certificat passe en clair ; en TLS 1.3 il est chiffré. Le nom demandé (SNI) reste visible dans les deux cas.
- `curl -v` raconte la poignée de main, `s_client -brief` la résume.
:::
