# ipsec-swan : reste a faire (worktree /home/user/wt-swan, sans push)

1. FAIT : fusion de mandeng d97b61ad4 commitee (wip), Charon.ts adapte au moteur message par message.
   Sondes charon / xfrm / strongswan : 57/57 attendus apres correction du test DELETE IKEv1 (a relancer).
2. EN COURS : 202 fichiers (/tmp/ip-swan/t3.txt, journal /tmp/ip-swan/t3.log). Echecs vus : ezvpn-client-triggers
   (flow restrict), fortigate-zero-to-hero-labs 04, 05, 11. A comparer avec mandeng seul (/tmp/ip-swan/base, base.log).
3. Fusionner le nouveau mandeng (EspInUdp.ts identique, pairs « adresse:port » derriere un NAT : dans Charon.ts,
   lire l'adresse avec peerAddress() avant tout `new IPAddress(peerIp)`), puis rejouer NOMADE-LNX
   (/tmp/ip-swan/run.sh /tmp/ip-nom/p1.json /tmp/ip-nom/n1.txt /tmp/ip-swan/n.out) : ping 2/2 attendu.
4. Plusieurs CHILD_SA sous une IKE_SA (conns de meme configuration de pair, `ipsec down nom{n}`) : modification prete,
   non appliquee, dans /tmp/ip-swan/m3.py (python3 depuis la racine du worktree) ; a tester, sonde a ecrire, TODO.md a jour.
5. Typecheck sous `flock /tmp/heavy.lock` (la derniere fois tsc a ete tue faute de memoire ; base mesuree 250).
6. Rapport final.
# Chantier du livre « IPsec, de zero a heros » (modele : tutoriels/rman-de-zero-a-heros)
Trois agents : vues (ecrans Huawei VRP + Cisco), strongswan (passerelle, repondeur, ip xfrm, cles publiques), livre (partie 1 et infrastructure). Moteur IKE par etapes : session principale.
## Table des matieres
00 Avant-propos
P1 Les fondations : 1 Pourquoi chiffrer ; 2 Le laboratoire ; 3 Boite a outils du cryptographe ; 4 Se mettre d'accord en public ; 5 Sous le capot d'IPsec ; 6 Notre premier tunnel (Cisco-Huawei IKEv1) + TP
P2 Construire : 7 Lire une negociation IKEv1 ; 8 IKEv2 (FortiGate-Cisco) ; 9 Choisir ses algorithmes (PFS, durees) ; 10 La vie d'un tunnel (renouvellement, DPD, clear) ; 11 strongSwan passerelle (Linux-FortiGate) ; 12 Huawei-FortiGate et dictionnaire ; 13 Politiques ou routes, filtrage, exemption NAT ; 14 MTU/MSS ; TP
P3 Les nomades : 15 NAT-T ; 16 Autorite de certification ; 17 Certificats site a site ; 18 Solene a l'hotel (Windows IKEv2 EAP) ; 19 Yannick (Linux) ; 20 TP
P4 Depanner, durcir, auditer : 21 Methode ; 22 La phase 1 ne monte pas ; 23 Le tunnel est monte mais rien ne passe ; 24 Durcir ; 25 Auditer ; 26 TP une journee aux Moulins ; 27 Et maintenant
Annexes A quelle commande pour quelle question (5 marques) ; B dictionnaire d'une marque a l'autre ; C messages d'erreur
## Etat au 24/12 10 h UTC
Pousse sur mandeng : partie 1 du livre (ch. 0-5), moteur IKE par etapes, vues VRP/IOS, NAT-T a plusieurs clients.
Branches locales en cours : ipsec-swan (strongSwan), ipsec-livre (ch. 6 et partie 2).
Script mesure pour la partie 3 (CA sur SRV-ERP, tftp, FortiGate dial-up EAP, Windows et Linux a l'hotel) : voir la sonde probe-two-roamers-behind-one-nat-reach-the-fortigate.test.ts.
A faire ensuite : verifier le livre FortiGate (test + labs) apres le nouveau moteur, partie 3, partie 4, annexes, PDF, e2e.
