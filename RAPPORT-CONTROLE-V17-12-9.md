# Rapport de contrôle — Facturation v17.12.9

## Modifications
- Remplacement de `js/pdf-generator.js` par le fichier transmis par l'utilisateur.
- Conservation des exports PDF existants (factures, devis, avoirs, acomptes et bons de livraison).
- Mise en page du cachet et de la signature réunie dans un seul cadre, selon le fichier transmis.
- Correction de l'espacement des acomptes déjà facturés et du net à payer, selon le fichier transmis.
- Ajout de la Balance générale dans le journal des écritures comptables.
- Filtres par période, entreprise et statut. Par défaut, seules les écritures validées sont retenues ; les brouillons peuvent être inclus explicitement.
- Affichage des mouvements Débit/Crédit, soldes débiteurs/créditeurs, alerte si la balance n'est pas équilibrée, export CSV et export PDF.
- Mise à jour de la section Aide et du cache applicatif.

## Contrôles réalisés
- `node --check` sur tous les fichiers JavaScript du projet : réussi.
- Génération d'un PDF Balance générale d'exemple : réussi.
- Vérification du PDF avec `pdfinfo` : PDF A4 valide, échantillon multi-pages.
- Vérification du texte extrait du PDF : titre, période, comptes, montants et totaux présents.
- Archive ZIP : vérifiée après création.

## Limites
- Aucun test complet dans un navigateur connecté à Supabase n'a été réalisé.
- Les écritures automatiques restent des brouillons tant qu'elles ne sont pas validées. La Balance générale est réglée par défaut sur « Validées uniquement » ; choisir « Toutes » pour inclure les brouillons lors d'un contrôle interne.
- Le plan comptable présent dans l'application reste un extrait configurable du PCGE/CGNC. La balance doit être revue par le comptable avant usage officiel.
