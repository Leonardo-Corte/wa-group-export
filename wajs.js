const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const fs = require('fs');
const path = require('path');

const OUT_DIR = path.join(__dirname, 'output');
const GROUPS_FILE = path.join(__dirname, 'groups.txt');
if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR);

const safeName = s => s.replace(/[^a-zA-Z0-9À-ÿ_-]+/g, '_').slice(0, 60) || 'gruppo';

const client = new Client({
  authStrategy: new LocalAuth({ dataPath: path.join(__dirname, 'wajs-session') }),
  puppeteer: {
    headless: false,
    args: ['--no-sandbox'],
    protocolTimeout: 600000,
  },
});

client.on('qr', qr => {
  console.log('\n=== QR CODE ===');
  qrcode.generate(qr, { small: true });
  console.log('Scansiona con WhatsApp telefono → Dispositivi collegati → Collega');
});

client.on('authenticated', () => console.log('Autenticato.'));
client.on('auth_failure', m => console.log('Auth fail:', m));

client.on('ready', async () => {
  console.log('\n=== READY ===\n');

  const wantedNames = fs.readFileSync(GROUPS_FILE, 'utf8').split('\n').map(s => s.trim()).filter(Boolean);
  console.log('Cerco', wantedNames.length, 'gruppi...');

  const chats = await client.getChats();
  const groups = chats.filter(c => c.isGroup);
  console.log('Gruppi totali in account:', groups.length);

  const matched = [];
  for (const w of wantedNames) {
    const wlc = w.toLowerCase();
    const cand = groups.find(g => (g.name || '').toLowerCase() === wlc)
              || groups.find(g => (g.name || '').toLowerCase().includes(wlc.slice(0, Math.min(20, wlc.length))));
    if (cand) {
      matched.push({ wanted: w, chat: cand });
      console.log(`  OK: "${w}" → "${cand.name}" (${cand.participants?.length || '?'} membri)`);
    } else {
      console.log(`  MISS: "${w}" non trovato`);
    }
  }

  for (let i = 0; i < matched.length; i++) {
    const { wanted, chat } = matched[i];
    const idx = i + 1;
    console.log(`\n[${idx}] ${chat.name} — estrazione...`);

    const fullChat = await client.getChatById(chat.id._serialized);
    const participants = fullChat.participants || [];
    console.log(`    ${participants.length} partecipanti`);

    const rows = [];
    for (const p of participants) {
      const jid = p.id._serialized;
      const num = '+' + jid.split('@')[0].replace(/[^0-9]/g, '');
      let name = '';
      try {
        const contact = await client.getContactById(jid);
        name = contact.name || contact.pushname || contact.shortName || contact.verifiedName || '';
      } catch {}
      rows.push({ number: num, name, isAdmin: p.isAdmin || p.isSuperAdmin });
    }

    const fname = path.join(OUT_DIR, `${idx}_${safeName(chat.name)}.csv`);
    const csv = 'numero,nome,admin\n' + rows.map(r => `${r.number},"${(r.name||'').replace(/"/g,'""')}",${r.isAdmin ? 'si' : ''}`).join('\n');
    fs.writeFileSync(fname, csv);
    console.log(`    DONE → ${fname}`);
  }

  console.log('\n=== TUTTO FATTO ===');
  console.log('CSV in:', OUT_DIR);
  await client.destroy();
  process.exit(0);
});

client.initialize();
