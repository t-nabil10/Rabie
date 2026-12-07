# Rapport de contrôle — v17.12.0 Règlements clients et achats/fournisseurs

## Base et conservation des données
- Dérivée de `Facturation-v17-11-1-reglements-comptables.zip`.
- Aucun changement IndexedDB ni SQL Supabase requis.
- Fournisseurs, achats et règlements fournisseurs sont stockés dans les clés `accounting_suppliers` et `accounting_purchases` du store `settings` existant.
- Le store `settings` fait déjà partie des données synchronisées, exportées et restaurées.

## Règlements clients
- Nouvelle liste des factures réelles non soldées dans Comptabilité.
- Le solde tient compte des paiements et des avoirs via la fonction existante `solde()`.
- Accès direct à la fenêtre Paiements existante : ajout d'un paiement partiel ou règlement du solde.
- Les écritures clients sont rafraîchies après chaque opération.

## Achats et fournisseurs
- Création/modification des fiches fournisseurs (raison sociale, ICE, téléphone, e-mail, adresse).
- Enregistrement des achats par entreprise, date, numéro de facture, désignation, catégorie, HT et taux TVA.
- Calcul automatique TVA/TTC ; règlement initial facultatif et règlements complémentaires multiples.
- Suivi des montants TTC, réglés et restant dus ; export du journal des achats CSV.
- Suppression fournisseur bloquée si lié à des achats ; suppression achat bloquée en présence de règlements ou d'écriture validée.
- Modification/suppression d'un achat bloquée si une écriture d'achat ou de règlement est déjà validée.

## Écritures générées
- Facture d'achat : débit du compte de charge/immobilisation choisi, débit TVA récupérable 34552 si TVA positive, crédit fournisseurs 4411.
- Règlement fournisseur : débit fournisseurs 4411, crédit caisse/banque/compte de trésorerie selon le mode.
- Les écritures sont en brouillon et doivent être vérifiées puis validées manuellement.
- Comptes proposés à confirmer par le comptable selon l'activité, le régime TVA et la nature de la dépense.

## Vérifications exécutées
- `node --check` sur tous les fichiers JavaScript : OK.
- Contrôle de présence du nouveau module dans le cache du service worker : OK.
- Intégrité de l'archive ZIP : contrôlée après assemblage.

## Limites
- Pas de rapprochement bancaire, grand livre complet, balance, clôture ni déclaration TVA automatique.
- Aucun test end-to-end dans navigateur ni test Supabase multi-appareils exécuté dans cet environnement. À vérifier après installation sur l'application publiée.
