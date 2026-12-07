// Réservation centralisée des numéros : Supabase attribue chaque numéro atomiquement.
import * as db from './database.js';
import { SB_URL, SB_KEY, accessToken } from './sb-auth.js';
import { formatNumber, pad } from './invoice-logic.js';

export async function reserveDocumentNumber({ entrepreneurId, date, series = 'F', usedNumbers = [] }) {
  if (!entrepreneurId || !/^\d{4}-\d{2}-\d{2}$/.test(String(date))) throw new Error('Entreprise ou date invalide pour la numérotation.');
  if (!['F', 'FC', 'AV', 'BL', 'DV', 'AC'].includes(series)) throw new Error('Série de numérotation inconnue.');
  const [year, month] = date.split('-').map(Number);
  const key = series === 'F' ? `${entrepreneurId}|${year}-${pad(month)}` : `${entrepreneurId}|${series}-${year}-${pad(month)}`;
  let local = Number((await db.get('counters', key))?.value || 0);
  const used = new Set(usedNumbers);
  // En cas de collision avec un ancien numéro local, on brûle ce numéro réservé et on en demande un autre.
  for (let attempt = 0; attempt < 20; attempt++) {
    const response = await fetch(`${SB_URL}/rest/v1/rpc/reserve_facturation_number`, {
      method: 'POST', cache: 'no-store',
      headers: { apikey: SB_KEY, Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_entrepreneur_id: String(entrepreneurId), p_series: series, p_year: year, p_month: month, p_min_value: local })
    });
    if (!response.ok) {
      let message = ''; try { const j = await response.json(); message = j.message || j.details || j.hint || j.error || ''; } catch {}
      throw new Error(message || `Impossible de réserver le numéro auprès de Supabase (${response.status}). Vérifiez que la migration de numérotation centrale est exécutée et que vous êtes connecté.`);
    }
    const payload = await response.json();
    const n = Number(Array.isArray(payload) ? payload[0]?.reserve_facturation_number : (payload?.reserve_facturation_number ?? payload));
    if (!Number.isSafeInteger(n) || n < 1) throw new Error('Supabase a retourné un numéro de facture invalide.');
    local = n;
    await db.put('counters', { key, value: n });
    const number = formatNumber(year, month, n, series === 'F' ? 'F' : series);
    if (!used.has(number)) return number;
  }
  throw new Error('Trop de collisions de numérotation. Synchronisez vos données puis réessayez.');
}
