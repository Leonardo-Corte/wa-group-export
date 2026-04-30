const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const USER_DATA = path.join(__dirname, 'wa-profile');
const OUT_DIR = path.join(__dirname, 'output');
const TRIGGER = path.join(__dirname, 'trigger.txt');
if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR);
if (fs.existsSync(TRIGGER)) fs.unlinkSync(TRIGGER);

const sleep = ms => new Promise(r => setTimeout(r, ms));

function safeName(s) {
  return s.replace(/[^a-zA-Z0-9À-ÿ_-]+/g, '_').slice(0, 60) || 'gruppo';
}

async function waitTrigger() {
  while (true) {
    if (fs.existsSync(TRIGGER)) {
      const v = fs.readFileSync(TRIGGER, 'utf8').trim().toLowerCase();
      fs.unlinkSync(TRIGGER);
      return v;
    }
    await sleep(1000);
  }
}

async function findParticipantsPanel(page) {
  return await page.evaluate(() => {
    document.querySelectorAll('[data-wa-vpanel]').forEach(e => e.removeAttribute('data-wa-vpanel'));

    const isInChatList = (el) => {
      let p = el;
      while (p) {
        const al = (p.getAttribute && (p.getAttribute('aria-label') || '')) || '';
        if (/chat list|elenco chat|lista chat/i.test(al)) return true;
        p = p.parentElement;
      }
      return false;
    };

    const candidates = [...document.querySelectorAll('[aria-rowcount], [role="grid"], [role="list"]')];
    let best = null, bestCount = 0;
    for (const c of candidates) {
      if (isInChatList(c)) continue;
      const ar = parseInt(c.getAttribute('aria-rowcount') || '0', 10);
      const items = c.querySelectorAll('[role="listitem"], [role="row"], [role="gridcell"]').length;
      const score = ar || items;
      const rect = c.getBoundingClientRect();
      if (rect.left < 350) continue;
      if (score > bestCount) { best = c; bestCount = score; }
    }
    if (!best) return { found: false };
    let scroller = best;
    let parent = best;
    for (let i = 0; i < 8 && parent; i++) {
      if (parent.scrollHeight > parent.clientHeight + 50) { scroller = parent; break; }
      parent = parent.parentElement;
    }
    scroller.setAttribute('data-wa-vpanel', '1');
    const ar = parseInt(best.getAttribute('aria-rowcount') || '0', 10);
    return { found: true, expected: ar, currentItems: best.querySelectorAll('[role="listitem"], [role="row"], [role="gridcell"]').length };
  });
}

async function getGroupNameFromHeader(page) {
  return await page.evaluate(() => {
    const dialogs = [...document.querySelectorAll('[role="dialog"]')];
    for (const d of dialogs) {
      const h = d.querySelector('h1, h2, [data-testid*="title"], header span');
      if (h) {
        const t = (h.innerText || h.textContent || '').trim();
        if (t && t.length < 100) return t;
      }
    }
    const headers = [...document.querySelectorAll('header span[dir="auto"], header span[title]')];
    for (const h of headers) {
      const r = h.getBoundingClientRect();
      if (r.left > 300) {
        const t = (h.innerText || h.title || '').trim();
        if (t && t.length < 100) return t;
      }
    }
    return 'gruppo_' + Date.now();
  });
}

async function processCurrentGroup(page, groupIdx) {
  const groupName = await getGroupNameFromHeader(page);
  console.log(`\n=== GRUPPO ${groupIdx}: ${groupName} ===`);

  const info = await findParticipantsPanel(page);
  console.log('Pannello:', JSON.stringify(info));

  if (!info.found) {
    console.log('!! Pannello partecipanti non trovato.');
    console.log('   Apri info gruppo + click "View all" manualmente, poi rilancia "go".');
    return;
  }

  const expected = info.expected || info.currentItems || 0;
  const out = [];
  const seen = new Set();
  let stuckScrolls = 0;
  let lastScrollTop = -1;

  await page.evaluate(() => {
    const p = document.querySelector('[data-wa-vpanel]');
    if (p) p.scrollTop = 0;
  });
  await sleep(500);

  while (true) {
    const items = await page.evaluate(() => {
      const p = document.querySelector('[data-wa-vpanel]');
      if (!p) return { lost: true };
      const rows = [...p.querySelectorAll('[role="listitem"], [role="row"], [role="gridcell"]')];
      const arr = rows.map(r => {
        const ar = r.getAttribute('aria-rowindex') || r.getAttribute('data-index') || '';
        const txt = (r.innerText || '').slice(0, 100);
        const rect = r.getBoundingClientRect();
        return { ar, txt, top: rect.top, bottom: rect.bottom };
      });
      return { rows: arr, scrollTop: p.scrollTop, scrollMax: p.scrollHeight - p.clientHeight, vh: window.innerHeight };
    });

    if (items.lost) { console.log('Pannello perso'); break; }

    const visible = items.rows.filter(it => it.top > 50 && it.bottom < items.vh - 50);
    const visibleUnseen = visible.filter(it => !seen.has(it.ar || it.txt));

    if (!visibleUnseen.length) {
      if (items.scrollTop >= items.scrollMax - 5) break;
      const newTop = Math.min(items.scrollTop + 200, items.scrollMax);
      await page.evaluate((t) => {
        const p = document.querySelector('[data-wa-vpanel]');
        if (p) p.scrollTop = t;
      }, newTop);
      await sleep(700);
      if (items.scrollTop === lastScrollTop) {
        stuckScrolls++;
        if (stuckScrolls > 6) break;
      } else stuckScrolls = 0;
      lastScrollTop = items.scrollTop;
      continue;
    }

    for (const item of visibleUnseen) {
      const key = item.ar || item.txt;
      if (seen.has(key)) continue;
      seen.add(key);

      const nameFromList = (item.txt || '').split('\n')[0].trim();

      try {
        const clicked = await page.evaluate((k) => {
          const p = document.querySelector('[data-wa-vpanel]');
          const rows = [...p.querySelectorAll('[role="listitem"], [role="row"], [role="gridcell"]')];
          for (const r of rows) {
            const ar = r.getAttribute('aria-rowindex') || r.getAttribute('data-index') || '';
            const t = (r.innerText || '').slice(0, 100);
            if (ar === k || t === k) {
              const cb = r.querySelector('[role="button"]') || r;
              cb.click();
              return true;
            }
          }
          return false;
        }, key);

        if (!clicked) continue;
        await sleep(700);

        const data = await page.evaluate(() => {
          const dialogs = [...document.querySelectorAll('[role="dialog"], [data-animate-modal-popup]')];
          let target = dialogs[dialogs.length - 1];
          if (!target) {
            const popups = [...document.querySelectorAll('div')].filter(d => {
              const r = d.getBoundingClientRect();
              return r.width > 200 && r.width < 600 && r.height > 100 && (d.innerText || '').match(/\+\d/);
            });
            target = popups[popups.length - 1];
          }
          if (!target) return { num: '', name: '' };
          const txt = target.innerText || '';
          const m = txt.match(/\+\d[\d\s\-]{6,}\d/g);
          const num = m ? m[0].replace(/[\s-]/g, '') : '';
          const lines = txt.split('\n').map(l => l.trim()).filter(Boolean);
          const cardName = lines.find(l => !/^\+/.test(l) && !/messag|ricer|chiama|info|encrypt|crittograf|exit|esci|rimu|block|blocca|report/i.test(l) && l.length < 80 && l.length > 1) || '';
          return { num, name: cardName };
        });

        const finalName = data.name || nameFromList;
        const phoneInListMatch = nameFromList.match(/\+\d[\d\s\-]{6,}\d/);
        const finalNum = data.num || (phoneInListMatch ? phoneInListMatch[0].replace(/[\s-]/g, '') : '');

        out.push({ name: finalName, number: finalNum });
        if (out.length % 25 === 0 || out.length <= 3) {
          console.log(`[${groupIdx}] ${out.length}/${expected || '?'} | ${finalName} | ${finalNum}`);
        }

        const closed = await page.evaluate(() => {
          const closeBtns = [...document.querySelectorAll('[aria-label="Chiudi"], [aria-label="Close"]')];
          const popupClose = closeBtns.find(b => {
            const r = b.getBoundingClientRect();
            return r.width > 0 && r.width < 100;
          });
          if (popupClose) { popupClose.click(); return true; }
          return false;
        });
        if (!closed) await page.keyboard.press('Escape');
        await sleep(300);

        const stillThere = await page.evaluate(() => !!document.querySelector('[data-wa-vpanel]'));
        if (!stillThere) {
          console.log('Pannello partecipanti chiuso (probabilmente Escape l\'ha chiuso). Stop questo gruppo.');
          break;
        }
      } catch (e) {
        console.log('skip', key, e.message);
      }
    }

    const stillThere = await page.evaluate(() => !!document.querySelector('[data-wa-vpanel]'));
    if (!stillThere) break;
  }

  const fname = path.join(OUT_DIR, `${groupIdx}_${safeName(groupName)}.csv`);
  const csv = 'nome,numero\n' + out.map(r => `"${(r.name||'').replace(/"/g, '""')}",${r.number||''}`).join('\n');
  fs.writeFileSync(fname, csv);
  console.log(`\n[${groupIdx}] DONE → ${fname} (${out.length}/${expected || '?'} membri)\n`);
}

(async () => {
  const ctx = await chromium.launchPersistentContext(USER_DATA, {
    headless: false,
    viewport: { width: 1280, height: 900 },
  });
  const page = ctx.pages()[0] || await ctx.newPage();
  await page.goto('https://web.whatsapp.com');

  console.log('\n========================================');
  console.log('FLUSSO MANUALE per ogni gruppo:');
  console.log('1. Tu apri gruppo nel browser');
  console.log('2. Tu click nome gruppo header → Info gruppo');
  console.log('3. Tu click "View all 557 more" (lista intera virtualizzata)');
  console.log('4. echo go > trigger.txt → script processa quel gruppo');
  console.log('5. Quando "DONE", chiudi pannelli, apri prossimo gruppo, ripeti');
  console.log('6. echo fine > trigger.txt → quit');
  console.log('========================================\n');

  let groupIdx = 0;
  while (true) {
    console.log('In attesa "go" (o "fine")...');
    const v = await waitTrigger();
    if (v === 'fine' || v === 'close' || v === 'quit') break;
    if (v !== 'go' && v !== 'start') { console.log('Trigger ignorato:', v); continue; }
    groupIdx++;
    try {
      await processCurrentGroup(page, groupIdx);
    } catch (e) {
      console.log('Errore:', e.message);
    }
  }

  console.log('Chiudo browser. CSV in:', OUT_DIR);
  await ctx.close();
})();
