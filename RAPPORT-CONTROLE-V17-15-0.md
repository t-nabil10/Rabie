# Rapport de contrôle — v17.15.0 Gestion de la TVA

## Fonctionnalités
- Ajout d'un état TVA dans Journal des écritures : TVA collectée sur factures/avoirs, TVA portée sur achats et charges, bases HT, solde théorique et filtres période/entreprise/statut. Raccourcis de période : mois, trimestre, année en cours, plus dates personnalisées.
- Les avoirs diminuent la TVA collectée.
- Les écritures brouillon/validée sont filtrées selon le statut de l'écriture comptable liée.
- Exports PDF et CSV.
- Configuration des taux proposés pour les prochaines factures commerciales, achats et charges ; les pièces existantes gardent leurs taux.
- Aide mise à jour.

## Limites explicites
- Le rapport est un outil de suivi interne, pas une déclaration fiscale.
- La TVA déductible n'est pas automatiquement qualifiée selon la nature de la dépense, les justificatifs ou les exclusions légales.
- Les documents sans écriture comptable liée sont exclus.
- Aucun envoi à l'administration et aucune migration SQL.

## Contrôles techniques
- `node --check` exécuté sur les 44 fichiers JavaScript du projet et le service worker : OK.
- Génération d'un PDF de suivi TVA de test : signature `%PDF-1.4`, ouverture par `pdfinfo`, texte des totaux vérifié par `pdftotext` : OK.
- PDF multipage de test (75 lignes) : 3 pages, texte du titre et des totaux vérifié : OK.
