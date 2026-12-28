## Annexe A : toutes les formules à connaître

L'examen ne fournit **aucun** formulaire. Recopiez cette annexe à la main une fois par semaine : au bout d'un mois, vous n'en aurez plus besoin.

### Fondations

| Quoi | Formule |
|------|---------|
| Perte attendue | EL = PD × LGD × EAD |
| Risque d'un portefeuille | σ² = w~A~²σ~A~² + w~B~²σ~B~² + 2 w~A~ w~B~ ρ σ~A~ σ~B~ |
| Bêta | β = Cov(R~i~, R~M~) ÷ σ~M~² = ρ σ~i~ ÷ σ~M~ |
| MEDAF | E(R) = R~f~ + β (R~M~ − R~f~) |
| Sharpe ; Treynor | (R~p~ − R~f~) ÷ σ~p~ ; (R~p~ − R~f~) ÷ β~p~ |
| Alpha de Jensen | R~p~ − [R~f~ + β~p~ (R~M~ − R~f~)] |
| Ratio d'information | moyenne (R~p~ − R~b~) ÷ écart type (R~p~ − R~b~) |
| Fama-French | R~f~ + β~M~ (R~M~ − R~f~) + β~s~ SMB + β~v~ HML |

### Quantitatif

| Quoi | Formule |
|------|---------|
| Bayes | P(B sachant A) = P(A sachant B) P(B) ÷ P(A) |
| Combinaison linéaire | Var(aX + bY) = a²σ~X~² + b²σ~Y~² + 2ab Cov |
| Binomiale | moyenne np ; variance np(1 − p) |
| Poisson | λ^k^ e^−λ^ ÷ k! ; moyenne = variance = λ |
| Test d'une moyenne | t = (x̄ − μ~0~) ÷ (s ÷ √n) |
| Test d'une variance | (n − 1) s² ÷ σ~0~² ; khi-deux |
| Régression | β = Cov(X, Y) ÷ Var(X) ; α = Ȳ − β X̄ |
| R² ajusté | 1 − (n − 1) ÷ (n − k − 1) × (1 − R²) |
| VIF | 1 ÷ (1 − R~j~²) |
| AR(1) | moyenne δ ÷ (1 − φ) ; variance σ² ÷ (1 − φ²) |
| Jarque-Bera | n ÷ 6 × [S² + (K − 3)² ÷ 4] |
| Précision ; rappel | TP ÷ (TP + FP) ; TP ÷ (TP + FN) |

### Marchés

| Quoi | Formule |
|------|---------|
| Prix à terme | S e^rT^ ; (S − I) e^rT^ ; S e^(r−q)T^ |
| Matière première | S e^(r+u−y)T^ |
| Change | S (1 + r~cotation~)^T^ ÷ (1 + r~base~)^T^ |
| Valeur d'un *forward* long | (F~0~ − K) e^−rT^ |
| Couverture optimale | h* = ρ σ~S~ ÷ σ~F~ ; N = h* Q~A~ ÷ Q~F~ |
| Couverture d'actions | N = (β* − β) V~A~ ÷ V~F~ |
| Couverture de taux | N = P D~P~ ÷ (V~F~ D~F~) |
| Parité *call-put* | c + K e^−rT^ = p + S |
| Taux à terme | (R~2~T~2~ − R~1~T~1~) ÷ (T~2~ − T~1~) |
| Mensualité | P i ÷ [1 − (1 + i)^−n^] |
| CPR et SMM | CPR = 1 − (1 − SMM)^12^ |
| Moins chère à livrer | minimum de prix − futures × CF |
| Swap (reçoit le fixe) | B~fixe~ − B~variable~ |

### Évaluation

| Quoi | Formule |
|------|---------|
| VaR normale | z σ − μ ; mise à l'échelle par √T |
| EWMA | σ² = λ σ² + (1 − λ) r² |
| GARCH | σ² = ω + α r² + β σ² ; long terme ω ÷ (1 − α − β) |
| Survie | e^−λt^ ; λ ≈ écart ÷ (1 − recouvrement) |
| Écart type d'un prêt | L √[PD (1 − PD)] |
| Portefeuille de *n* prêts | σ √[n + n(n − 1) ρ] |
| Capital de crédit | (WCDR − PD) × LGD × EAD |
| Duration modifiée | D~Mac~ ÷ (1 + y/m) |
| Duration effective | (P~−~ − P~+~) ÷ (2 P~0~ Δy) |
| Variation du prix | −D Δy + ½ C (Δy)² |
| DV01 | P × D × 0,0001 |
| Arbre | u = e^σ√Δt^ ; d = 1/u ; p = (e^rΔt^ − d) ÷ (u − d) |
| Black-Scholes-Merton | S N(d~1~) − K e^−rT^ N(d~2~) |
| d~1~ ; d~2~ | [ln(S/K) + (r + σ²/2) T] ÷ (σ√T) ; d~1~ − σ√T |
| Delta | *call* N(d~1~) ; *put* N(d~1~) − 1 |
| Delta-gamma | Δ ΔS + ½ Γ (ΔS)² |
| Warrant | *call* × N ÷ (N + M) |
