## Le compte de résultat, ou l'histoire d'une année

« Le bénéfice a pris 18 % ! » disait Octave. Ouvrons donc le film de l'année.

| Ateliers Merisier (millions d'euros) | 2025 | 2026 |
|---|:---:|:---:|
| **Chiffre d'affaires** (*revenue*, *sales*) | {{= a.sales ; 0}} | {{= b.sales ; 0}} |
| Coût des ventes (*cost of sales*, COGS) | −{{= a.costOfSales ; 0}} | −{{= b.costOfSales ; 0}} |
| **Marge brute** (*gross profit*) | {{= a.gross ; 0}} | {{= b.gross ; 0}} |
| Frais commerciaux et administratifs (SG&A) | −{{= a.selling ; 0}} | −{{= b.selling ; 0}} |
| Recherche et développement | −{{= a.research ; 0}} | −{{= b.research ; 0}} |
| **EBITDA** | {{= a.ebitda ; 0}} | {{= b.ebitda ; 0}} |
| Amortissements (*depreciation*) | −{{= a.depreciation ; 0}} | −{{= b.depreciation ; 0}} |
| **Résultat opérationnel** (*operating income*, EBIT) | {{= a.ebit ; 0}} | {{= b.ebit ; 0}} |
| Intérêts (*interest*) | −{{= a.interest ; 0}} | −{{= b.interest ; 0}} |
| **Résultat avant impôt** (*pretax*) | {{= a.pretax ; 0}} | {{= b.pretax ; 0}} |
| Impôt, à 25 % | −{{= a.tax ; 2}} | −{{= b.tax ; 2}} |
| **Résultat net** (*net income*) | **{{= a.net ; 2}}** | **{{= b.net ; 2}}** |

On descend une cascade. À chaque marche, quelqu'un se sert : les fournisseurs, les salariés, l'usure, les prêteurs, l'État. Ce qui arrive en bas appartient aux actionnaires. Hausse du résultat net : {{= (b.net/a.net-1)*100 ; 1}} %. Octave disait vrai.

::: info
**EBIT** : *earnings before interest and taxes*. **EBITDA** : on remet aussi les amortissements (*depreciation and amortization*). Aucune norme ne définit l'EBITDA : chaque entreprise l'arrange un peu. Vérifiez toujours.
:::

### Quand une vente est-elle une vente ?

La règle tient en **cinq étapes**, communes aux deux référentiels :

1. identifier le **contrat** ;
2. identifier les **obligations** distinctes (*performance obligations*) ;
3. déterminer le **prix** ;
4. **répartir** ce prix entre les obligations ;
5. constater le revenu quand chaque obligation est **remplie**, c'est-à-dire quand le client a le contrôle.

Merisier vend 2 400 euros un vélo cargo, avec deux ans d'entretien. Séparément, le vélo vaut 2 200 euros et l'entretien 440.

- Le vélo : 2 400 × 2 200 ÷ 2 640 = **{{= 2400*2200/2640 ; 0}} euros**, à la livraison.
- L'entretien : 2 400 × 440 ÷ 2 640 = **{{= 2400*440/2640 ; 0}} euros**, étalés sur deux ans.

Vous reconnaissez la licence logicielle vendue avec son support.

**Les contrats longs.** Construire un pont prend trois ans. On constate le revenu **à l'avancement** (*over time*). Contrat de 90, coûts prévus de 60, dont 24 dépensés la première année : avancement de 40 %, revenu de **{{= 36 ; 0}}**, bénéfice de {{= 12 ; 0}}.

**Mandant ou agent ?** (*principal or agent*) Un site vend une chambre d'hôtel à 100 et garde 15. S'il contrôle la chambre avant de la vendre, son revenu est de 100. S'il ne fait que mettre en relation, son revenu est de **15**. Le bénéfice est identique ; le chiffre d'affaires est multiplié par sept.

**Le prix variable** : remises, retours, primes. On n'en compte que la partie qu'il est **très probable** de garder.

::: warning
Le revenu est la ligne la plus souvent maquillée. Un chiffre d'affaires qui grandit moins vite que les créances clients est un signal : on « vend » peut-être à des clients qui ne paieront pas.
:::

### Et les charges ?

**Le rattachement** (*matching*). Le coût d'un vélo se compte **en même temps** que sa vente, pas à l'achat des pièces. Les pièces attendent donc au bilan, dans les stocks. Les coûts sans lien avec une vente précise, comme le siège social, se comptent dans leur période.

**Immobiliser ou passer en charge** (*capitalize or expense*). Une dépense qui servira plusieurs années, comme une machine, entre au **bilan**, puis s'use dans le résultat, année après année : c'est l'**amortissement**. Une dépense consommée tout de suite, comme l'électricité, va directement dans le **résultat**.

Deux entreprises jumelles dépensent 30 en développement. L'une immobilise, et amortit sur 3 ans ; l'autre passe en charge. Résultat avant ces coûts et avant impôt : 50 par an.

| | Année 1 | Année 2 | Année 3 | Total |
|---|:---:|:---:|:---:|:---:|
| Immobilise | 40 | 40 | 40 | 120 |
| Passe en charge | 20 | 50 | 50 | 120 |

Même entreprise, même argent. Celle qui **immobilise** montre d'abord plus de bénéfice, plus d'actifs, un résultat plus lisse, et un flux d'exploitation plus élevé (la dépense y est classée en **investissement**). Ensuite, c'est l'inverse.

::: remember
Immobiliser **trop** : l'une des plus grosses fraudes comptables de l'histoire américaine, celle de WorldCom, révélée en 2002, consistait à peu près en cela. Des milliards de frais courants étaient déguisés en investissements.
:::

Les **intérêts** d'un emprunt qui finance la **construction** d'un actif long à bâtir s'ajoutent au coût de cet actif. L'analyste, lui, les remet dans les intérêts quand il juge la capacité à payer.

### Séparer l'habituel de l'accident

Nous voulons prévoir **demain**. Un incendie ou la vente d'un immeuble ne se répétera pas.

- **Activités abandonnées** (*discontinued operations*) : vendues ou sur le point de l'être. Présentées **à part**, tout en bas, nettes d'impôt.
- **Éléments inhabituels ou peu fréquents** (*unusual or infrequent*) : restructurations, dépréciations. Ils restent dans le résultat des activités poursuivies, mais l'analyste les isole.

Attention au « non récurrent » qui revient tous les ans : c'est du récurrent.

**Les changements de règle :**

| Changement | Exemple | Traitement |
|------------|---------|------------|
| de **méthode** | passer du coût moyen au FIFO | **rétrospectif** : on réécrit le passé |
| d'**estimation** | une machine durera 8 ans au lieu de 10 | **prospectif** : seulement le futur |
| **erreur** corrigée | un oubli | on retraite les années passées |

Une migration du schéma réécrit l'historique ; un changement de paramètre ne vaut que pour la suite.

### Tout ramener à 100

Pour comparer Merisier à un géant, on divise tout par le chiffre d'affaires : c'est le compte de résultat **en pourcentage** (*common-size*).

| % des ventes | 2025 | 2026 |
|---|:---:|:---:|
| Marge brute (*gross margin*) | {{= a.gross/a.sales*100 ; 1}} | {{= b.gross/b.sales*100 ; 1}} |
| SG&A | {{= a.selling/a.sales*100 ; 1}} | {{= b.selling/b.sales*100 ; 1}} |
| Marge opérationnelle (*operating margin*) | {{= a.ebit/a.sales*100 ; 1}} | {{= b.ebit/b.sales*100 ; 1}} |
| Marge nette (*net margin*) | {{= a.net/a.sales*100 ; 1}} | {{= b.net/b.sales*100 ; 1}} |

La marge brute gagne un point : les vélos se vendent mieux, ou coûtent moins cher à fabriquer. Bon signe. Nadia note au crayon : « hausse de prix, ou stocks gonflés ? » Patience, c'est au chapitre 32.

### À l'examen

{{drill:ch027}}

::: summary
- La cascade : ventes → marge brute → EBITDA → EBIT → avant impôt → net.
- Revenu en **cinq étapes** ; il se constate quand le client a le **contrôle**.
- Agent : seulement la commission. Contrat long : à l'avancement.
- **Immobiliser** : bénéfice et flux d'exploitation plus hauts au début, plus bas ensuite.
- Activités abandonnées : à part, nettes d'impôt. Méthode : rétrospectif. Estimation : prospectif.
- *Common-size* : tout en % des ventes.
:::
