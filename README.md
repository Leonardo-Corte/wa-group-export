# wa-group-export

Export WhatsApp group participants (phone numbers + names + admin flag) to CSV.

Uses [whatsapp-web.js](https://github.com/pedroslopez/whatsapp-web.js) to read group metadata via WhatsApp Web's internal API. No DOM scraping, no manual clicks. Handles groups with hundreds of members in seconds.

## Disclaimer

This tool automates WhatsApp Web. Automation may violate WhatsApp's Terms of Service and could result in account suspension. Use at your own risk, on your own account, only for groups you participate in. Do not redistribute exported phone numbers — they are personal data subject to GDPR / local privacy laws.

## Requirements

- Node.js 18+
- A phone with WhatsApp installed (for QR login)

## Setup

```bash
npm install
cp groups.example.txt groups.txt
# edit groups.txt: one group name per line, exactly as shown in WhatsApp
```

## Usage

```bash
node wajs.js
```

1. A Chromium window opens at `web.whatsapp.com`.
2. Scan the QR code (terminal or browser) with **WhatsApp → Settings → Linked Devices → Link a Device**.
3. Wait. The script:
   - loads all your chats
   - matches them against `groups.txt` (exact name first, then prefix match)
   - for each matched group, dumps `numero,nome,admin` to `output/N_GroupName.csv`
4. Done. CSVs in `./output/`.

Session is cached in `wajs-session/` — subsequent runs skip the QR step.

## Output format

```csv
numero,nome,admin
+391234567890,"Mario Rossi",si
+447911123456,"",
```

- `numero`: international format
- `nome`: contact name (from your address book) or WhatsApp pushname; empty if neither
- `admin`: `si` if group admin, empty otherwise

## Files

- `wajs.js` — main script (recommended)
- `export.js` — alternative DOM-scraping approach using Playwright (slower, fragile, kept for reference)
- `groups.txt` — your list of group names (gitignored)
- `output/` — generated CSVs (gitignored)
- `wajs-session/`, `wa-profile/` — auth state (gitignored, **never commit**)

## License

MIT
