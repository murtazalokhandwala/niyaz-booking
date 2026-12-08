# Imam Jaffer Us Sadiq (AS) Niyaz – slot booking

Guests open a personal WhatsApp link, say who's coming, pick a time slot and can change it later. Hosts manage the guest list, roster, requests and reminders from their phones.

- `index.html` – guest page (`…/?i=<personal token>`)
- `host.html` – host pages (PIN protected): Roster, Guests, Setup
- `assets/` – styles, shared code, `config.js` (the one file to edit after setup)
- `invite.png` – invitation image used as the WhatsApp link preview
- `apps-script/Code.gs` – backend; paste into the Google Sheet's Apps Script
- `tests/` – automated tests (not needed on the live site)

**Setup:** see [SETUP.md](SETUP.md).

## Tests

```
npm test                         # 32 backend scenario tests (Code.gs on emulated Google services)
npm run serve &                  # local site + emulated backend on :8765
npm run test:e2e                 # 32 iPhone-size browser tests (needs: pip install pytest playwright)
```

Covered scenarios:

- **Guests**
  - Couple and family answers: all, some (with drop-down), and regret
  - Full slots can't be picked; there is no waitlist
  - A slot that fills while the guest is choosing
  - Comment emails; changing slot or headcount; regret, then re-book
  - Lock date; bad links
- **Hosts**
  - PIN, including lockout after 10 wrong tries
  - Adding a couple (fixed at 2) or a family; duplicate numbers
  - iPhone .vcf import and pasted lists
  - Invitation message text, image preview and WhatsApp link
  - Copy message; send to another number
  - Book for them and moves over capacity
  - Marking a guest as can't attend
  - Requests: move and mark done
  - Evening-before reminders
  - Default and per-slot capacity, with booked slots protected
  - Edit, search, filter and remove guests
  - CSV download; latest updates
- **Robustness**
  - Double taps and slow networks: save guest, import, move, guest confirm
  - Buttons locked while saving; repeated requests ignored by the server
  - Phone formats from vCard (tel:, 00, brackets, unicode dashes) all stored as `+1 6477120752`
  - Auto-refresh and manual refresh without wiping open forms
  - Invitation picture: setup warning, preview tags, share-with-picture
