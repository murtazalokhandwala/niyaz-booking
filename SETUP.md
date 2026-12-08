# Imam Jaffer Us Sadiq (AS) Niyaz – booking app setup

One-time setup takes about 20–30 minutes. Use a **computer** for steps 1–4 (the Apps Script editor is hard to use on a phone). After that, everything runs from your iPhone.

What you'll end up with:

| Piece | Where it lives | Cost |
|---|---|---|
| Guest page + host pages | GitHub Pages, e.g. `https://YOURNAME.github.io/niyaz-booking/` | Free |
| Data (guests, slots, bookings, log) | A private Google Sheet in your Google Drive | Free |
| The "server" between them | Apps Script attached to that sheet | Free |

---

## Installing an update (you already set the app up)

Version 2 fixes double saves and phone formats, adds auto-refresh, and adds the picture options. To install it:

1. **Script:** in the sheet open **Extensions › Apps Script**. Replace all of `Code.gs` with the new `apps-script/Code.gs` and click **Save**. Then go to **Deploy › Manage deployments**, click ✏️, set **Version: New version**, and click **Deploy**. The URL stays the same.
2. **Tidy existing numbers:** reload the sheet and choose **Niyaz › Tidy phone numbers**. Every number becomes the `+1 6477120752` style.
3. **Website:** on GitHub, upload the new `assets/host.js`, `assets/guest.js`, `assets/common.js`, `assets/styles.css` and `host.html` (**Add file › Upload files** inside the `assets` folder, then **Commit**). **Don't** overwrite `assets/config.js` or `index.html` if you already edited them.
4. If you added someone twice before this fix, remove the extra one: **Guests › Edit details › Remove from guest list**.

---

## 1. Create the Google Sheet and add the script

1. Go to **sheets.new** and name the sheet **Niyaz Booking**.
2. Menu **Extensions › Apps Script**.
3. Delete the sample code in `Code.gs` and paste in the whole contents of **`apps-script/Code.gs`** from this folder. Click **Save** (💾).
4. Click the **⚙ Project Settings** gear on the left:
   - Set **Time zone** to **(GMT-05:00) Eastern Time – Toronto**.
5. Go back to the sheet tab in your browser and **reload** it. After a few seconds a **Niyaz** menu appears.
6. Choose **Niyaz › 1. Set up sheet**. Google asks you to authorize the script. Choose your account, then **Advanced › Go to Niyaz Booking (unsafe) › Allow**. ("Unsafe" only means Google hasn't reviewed your own private script.)
   - Four tabs appear: **Settings, Slots, Guests, Log**. The Settings tab already has the date, times, default of 10 people per slot, host names and address.
7. Choose **Niyaz › 2. Set host PIN** and enter a 4–8 digit PIN. You and Shahr Bano will use it to open the host pages.

> Don't rename the tabs or their header rows. You can read the sheet any time. Don't edit the `token`, `id`, `status` or `slotId` columns by hand. Use the app for bookings and moves so counts stay correct.

## 2. Publish the script as a web app

1. In the Apps Script editor click **Deploy › New deployment**.
2. Click the gear next to "Select type" › **Web app**.
3. Set:
   - **Description:** `Niyaz booking`
   - **Execute as:** **Me**
   - **Who has access:** **Anyone**
4. Click **Deploy** and copy the **Web app URL**. It ends in `/exec`.

"Anyone" lets guests reach the script without a Google account. They can only see their own invitation (through their private link). The guest list and roster need your PIN.

## 3. Put the website on GitHub Pages

1. Sign in at **github.com** (create a free account if needed).
2. Click **+ › New repository**. Name it `niyaz-booking`, choose **Public** (free Pages needs public), and click **Create repository**.
3. On the new repository page click **uploading an existing file**. Drag in **everything inside this folder** (`index.html`, `host.html`, `invite.png`, the `assets` folder, and the rest), then click **Commit changes**.
4. Go to **Settings › Pages**. Under "Build and deployment" choose **Deploy from a branch**, branch **main**, folder **/ (root)**, then click **Save**.
5. After a minute the page shows your site address, e.g. `https://YOURNAME.github.io/niyaz-booking/`.

No guest data goes to GitHub, only the pages. The PIN isn't in the code either.

## 4. Connect the two (two small edits on GitHub)

In your repository, open each file, click the ✏️ pencil, make the change, then click **Commit changes**:

1. **`assets/config.js`**: replace `PASTE_YOUR_WEB_APP_URL_HERE` with the Web app URL from step 2 (keep the quotes).
2. **`index.html`**: on the line with `og:image`, replace `https://YOUR-SITE/invite.png` with your site address plus `invite.png`, e.g. `https://YOURNAME.github.io/niyaz-booking/invite.png`. This is what makes the invitation picture appear in WhatsApp.

Wait about a minute for GitHub to republish.

## 5. Check everything on your iPhone

1. Open `https://YOURNAME.github.io/niyaz-booking/host.html` in Safari and enter your PIN.
   - Tip: **Share › Add to Home Screen** gives you a "Niyaz" app icon. Do the same on Shahr Bano's phone.
2. **Setup** tab: check the date, times, capacity per slot and the "Guests can change until" date, add both your emails under **Email alerts for regrets & comments**, then tap **Save event**.
3. **Guests › + Add guest**: add **yourself** as a test couple with your own WhatsApp number, then tap **Save guest › Send invite on WhatsApp**. Check that:
   - the message arrives with the invitation picture on top (the preview can take a few seconds to appear before you press send)
   - the link opens your guest page with your name
   - you can pick a slot and leave a comment (you should get an email)
   - choosing "Regretfully, we won't be able to attend" sends you a regret email
4. Remove the test guest: **Guests › Edit details › Remove from guest list**.

You're ready to add the real guest list.

---

## Adding guests from iPhone contacts

**Option A: contacts file (best for many guests)**
1. In the iPhone **Contacts** app, tap **Lists › Add List**, name it **Niyaz**, and add the guests.
2. Touch and hold the **Niyaz** list › **Export** › **Save to Files**.
3. In the host app: **Guests › Import / paste › Contacts file**, then choose the file.
4. Untick anyone you don't want, set **Couple** or **Family** (and how many) for each, then tap **Add**.

**Option B: "Copy for Niyaz" Shortcut (quick for a few guests)**

Create it once in the **Shortcuts** app:
1. Tap **+** and name the shortcut **Copy for Niyaz**.
2. Add the action **Select Contacts** and turn on **Select Multiple**.
3. Add **Repeat with Each** (Shortcuts fills in "Contacts" as the input).
4. Inside the repeat, add these three actions:
   - **Get Details of Contacts**, set to **Phone Numbers** of **Repeat Item**
   - **Get Item from List**, set to **First Item** (so a contact with several numbers gives one line)
   - **Text**: insert the variable **Repeat Item › Name**, type `, ` (comma and space), then insert **Item from List**
5. After **End Repeat**, add **Combine Text** (Combine **Repeat Results** with **New Lines**).
6. Add **Copy to Clipboard**.

To use it: run **Copy for Niyaz**, pick contacts, then in the host app go to **Guests › Import / paste › Paste guests**, paste, and tap **Read list**.

You can also type or paste lines like `Hussain bhai & Yakuta ben, 416 555 0101` straight into **Paste guests**.

## Everyday use

- **Send invites:** Guests tab › **Send invite**. WhatsApp opens with the message and that guest's personal link ready, and you press send. The invitation picture appears as the link preview at the top of the message (give it a second to load before pressing send). **Copy message** and **Other number** send the same link to a different phone, for example the wife's number.
- **Send with picture:** sends `invite.png` as a real photo with the message, through the iPhone share sheet. Choose WhatsApp, then pick the guest's chat yourself. The message is also copied, so if WhatsApp drops the caption, paste it in.
- **Phone numbers** are always saved as `+1 6477120752` (country code, space, number), however they were typed or imported.
- **Up to date automatically:** the host pages check for guest replies every 20 seconds, and whenever you switch back to the app. **Refresh** under the tabs checks right away. A form you're filling in is never wiped.
- **Tapping twice is safe:** buttons lock while something is saving, and the server ignores a repeated save. Adding a guest whose name is already on the list (with the same or no number) is refused.
- **Someone calls to change or cancel:** Roster › **Edit** next to their name (or Guests › **Edit RSVP**), then change how many, the slot, or **Can't attend**. Hosts may go over a slot's limit.
- **Someone replies by phone before using the link:** Guests › **Book for them**.
- **Guest requests:** comments appear at the top of the Roster. Use **Move / edit** or **Mark done**. You also get an email for every new comment and every regret.
- **Evening before (January 1):** Roster › **Evening-before reminders › Open**. Tap **Send** for each guest; each one is ticked once sent.
- **On the day:** Roster › **Print day sheet** or **Download list** (opens in Excel or Numbers). The Google Sheet is always up to date too.

## If you change the script later

After pasting a new `Code.gs`, go to **Deploy › Manage deployments**, click ✏️ on the existing deployment, set **Version: New version**, then **Deploy**. The URL stays the same, so the website needs no change.

## Troubleshooting

| You see | Fix |
|---|---|
| "The app is not connected yet" | `assets/config.js` still has the placeholder. Do step 4.1. |
| "Could not reach the server" | Check the Web app URL ends in `/exec`, and that the deployment has access **Anyone**. |
| "No host PIN yet" | Run **Niyaz › 2. Set host PIN** in the sheet. |
| "Too many wrong PINs" | Wait 10 minutes, or set the PIN again from the sheet menu. |
| No picture in WhatsApp | The Guests tab shows a yellow **"Invitation picture is not set up yet"** note when the `og:image` line in `index.html` is wrong, and the note gives the exact address to use (step 4.2). After fixing it, wait a minute for GitHub to republish, then send a new message and wait for the preview card before pressing send. **Send with picture** always attaches the photo. |
| A guest appears twice | Remove the extra one (Edit details › Remove). Version 2 prevents this. |
| Numbers look different from each other | Run **Niyaz › Tidy phone numbers** in the sheet. |
| No alert emails | Add addresses on the Setup tab and use **Niyaz › Send a test alert email** in the sheet. |
