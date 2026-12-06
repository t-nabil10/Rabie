import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
  const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY');
  const ADMIN_EMAIL = Deno.env.get('ADMIN_EMAIL') || 't.nabil10@gmail.com';
  const FROM_EMAIL = Deno.env.get('FROM_EMAIL') || 'Facturation <onboarding@resend.dev>';
  if (!RESEND_API_KEY) return json({ error: 'RESEND_API_KEY is not configured' }, 503);
  try {
    const { event, userId, requestId } = await req.json();
    if (!userId || !['signup', 'payment'].includes(event)) return json({ error: 'Invalid payload' }, 400);
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
    const { data: userData, error: userError } = await admin.auth.admin.getUserById(userId);
    if (userError || !userData.user) return json({ error: 'Unknown user' }, 404);
    const user = userData.user;
    let subject = 'Nouveau compte Facturation';
    let html = `<h2>Nouvelle inscription</h2><p>Nom : ${String(user.user_metadata?.full_name || 'Non renseigné').replace(/[<>]/g, '')}</p><p>E-mail : ${String(user.email || '').replace(/[<>]/g, '')}</p><p>ID : ${user.id}</p>`;
    if (event === 'payment') {
      if (!requestId) return json({ error: 'Missing requestId' }, 400);
      const { data: payment, error } = await admin.from('payment_requests').select('id,user_id,plan,amount_dh,reference,proof_path,status,created_at').eq('id', requestId).eq('user_id', userId).maybeSingle();
      if (error || !payment) return json({ error: 'Payment request not found' }, 404);
      subject = 'Nouveau justificatif de paiement Facturation';
      const { data: signed } = await admin.storage.from('payment-proofs').createSignedUrl(payment.proof_path, 60 * 60 * 24 * 7);
      html = `<h2>Nouveau justificatif de paiement</h2><p>Compte : ${String(user.email || '').replace(/[<>]/g, '')}</p><p>Formule : ${payment.plan === 'annual' ? 'Annuelle' : 'Mensuelle'}</p><p>Montant : ${payment.amount_dh} DH</p><p>Référence : ${String(payment.reference || '—').replace(/[<>]/g, '')}</p><p><a href="${signed?.signedUrl || '#'}">Ouvrir le justificatif (lien valable 7 jours)</a></p><p>Ouvrez l'administration Facturation pour valider le paiement.</p>`;
    }
    const sent = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ from: FROM_EMAIL, to: [ADMIN_EMAIL], subject, html }) });
    if (!sent.ok) return json({ error: 'Email provider rejected the message', details: await sent.text() }, 502);
    return json({ ok: true });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : 'Unexpected error' }, 500);
  }
});
