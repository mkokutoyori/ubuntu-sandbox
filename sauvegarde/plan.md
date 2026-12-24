# Livre IPsec : ou j'en suis (worktree /home/user/wt-livre, branche ipsec-livre, rien de pousse)

## Fait et commite
- Avant-propos, chapitres 1 a 6 (6 = premier tunnel + TP partie 1), point de controle 01-fin-partie-1.json, controles labHealth. Tests du livre verts (4 + 3).
- Commit WIP simulateur : MSS ceiling + formes no/undo, sonde 8/8 (7 tombent sans).

## A verifier
- Echecs dans 3 fichiers de la regression MSS, NON attribues : comparer avec la base (journaux livre-mesures/reg3.log et reg4.log) :
  new_firewall/fortigate-battery-03-security-pbr-ipsec-qos (cas 141), le fichier du cas OCSP, probe-ike-crosses-the-wire-message-by-message ("two lines of the crypto list are two pairs of SAs").

## En cours : partie 2 (steps/partTwo.ts a creer, puis BOOK_PARTS, LAB_HEALTH, book.json)
Ordre : 07 lire IKEv1, 08 IKEv2, 09 algorithmes, 10 vie d'un tunnel, (11 strongSwan, plus tard), 12 Huawei-FortiGate, 13 politiques ou routes, 14 MTU, 15 TP. Point de controle 02-fin-partie-2.json.
La premiere source de la partie 2 porte `# Partie 2 : Construire comme un pro {.part}` et part-intro.

## Scripts mesures (copie dans /tmp/ip/livre-mesures, sorties en .out)
Lanceur : r.sh LAB SCRIPT OUT [SAVE], avec _scratch_livre.test.ts (copie dans /tmp/ip ; ne jamais commiter).
10 = ch6 ; 11 = ch7 ; 12, 13 = ch8 ; 14, 15 = ch9 ; 16 = ch10 ; 17 = ch12 ; 18 = ch13 ; 19, 20, 21 = ch14.
Labs : l10 (K-A), l12 (+T-K IKEv2), l15 (+GCM/PFS/sha384/g19), l17 (+T-A), l18 (+silo, NAT, politiques).

## Cles (src/labs/ipsecZeroToHero/keys.ts)
K-A Meule-Bise-1187 ; T-K Froment-Dore-2406 ; T-A Epeautre-Gris-3315.

## Defauts mesures, non corriges
IPSecEngine.ts :
- fragments avant chiffrement : le second n'est jamais emis (PC-ANCELIN `ping -c 2 -s 1472 10.20.0.10` par K-A : un ESP par ping, 100 % de perte).
- mode agressif : l'identite du repondeur s'affiche 0.0.0.0.
- DPD : les relances partent a chaque intervalle, pas a l'intervalle de relance.
- IKE en AES-GCM (FortiGate aes256gcm-prfsha384, IOS aes-gcm-256 / prf sha384 / group 19) : NO_PROPOSAL.
- IKEv2 : duree de vie affichee 3600 au lieu de 86400 (defaut IOS).
- `%CRYPTO-5-IKMP_SA_NOT_AUTH ... (manual)` affiche sur VRP apres `reset ike sa`, et sur IOS apres clear.
Vues et CLI :
- show crypto isakmp sa sans colonne src en MM_NO_STATE / MM_KEY_EXCH.
- IOS : `prf` accepte puis perdu de la running-config ; `debug crypto ikev2` absent.
- FortiGate : diagnose vpn tunnel list montre les selecteurs configures, pas ceux negocies, et dh=14,5 avec pfs disable ; aucun evenement VPN au journal ; debug ike imprime des lignes de flux.
- VRP : dpd retransmit-interval, prf, `display ike sa v2` refuses.
- tcpdump : CDP imprime en hexadecimal sans -v.
- ip xfrm (vues), genpkey X25519/DH, `kill %1; wait`, vsftpd.log, comptes par defaut Huawei, routing-table VRP sans /32.
- IOS `crypto isakmp aggressive-mode disable` accepte mais jamais evalue : apres la commande sur R-KERMARIC, R-ANCELIN en `exchange-mode aggressive` monte encore son tunnel (IPSecEngine.aggressiveMode n'est qu'un drapeau d'emission).
## Runner partie 2 : src/__tests__/unit/labs/_scratch_p2.test.ts (non commite), sortie /tmp/lv/p2.out et p2.fail, FROM=ch08 pour filtrer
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
