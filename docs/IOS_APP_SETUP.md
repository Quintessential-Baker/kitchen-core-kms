# iPhone & iPad App: Setup, Testing and App Store

Kitchen Core is also packaged as a native iPhone and iPad app, built with [Capacitor](https://capacitorjs.com).
It shows as **Salvation Army KMS** on the home screen and **replaces the earlier "SA Kitchen" app**: it uses the same
bundle ID (`com.quintessentialbaker.butlerkms`), so it installs over that app as version 2.0.

The website on GitHub Pages keeps working exactly as before. The app adds:

- **Opens with no signal:** every library, style and font ships inside the app, so the screens load without internet.
  Kitchen data still comes from Supabase, so lists need a connection to fill in and save.
- **Printing:** every 🖨 button (POs, audit sheets, day-dot labels, temp logs, cleaning checklists) opens the iPhone print sheet, for AirPrint printers or Save to PDF.
- **Camera scanner:** a **📷 Scan** button next to the inventory search scans a barcode or SKU label and jumps to that item.
- **Push alerts:**
  - Every morning: leftover / day-dot tags that expire today or are past their use-by date.
  - Every service-day afternoon: a reminder if today's HACCP temperature log hasn't been saved.
  - Tapping an alert opens the right tab.
- **Backups:** "Download Full JSON Backup" opens the share sheet, so you can save the file to Files, AirDrop or Mail.

There is no sign-in. As on the website, each device connects with the Supabase URL and key under **⚙ Setup**.

| Path | What it is |
| --- | --- |
| `capacitor.config.json` | App name, bundle ID and plugin settings |
| `scripts/build-www.mjs` | Builds the offline copy of the site into `www/` |
| `js/native.js` | Printing, scanner and push code (does nothing on the website) |
| `ios/` | The Xcode project |
| `supabase/push_notifications.sql` | Table and function that store each device's push token, plus the alert schedule |
| `supabase/functions/core-daily-alerts/` | Edge Function that works out the alerts and sends them through Apple |

---

## Part 1: One-time setup on your Mac

1. Install **Xcode** from the Mac App Store, open it once, and accept the license.
2. Install **Node.js 24 LTS** from <https://nodejs.org>. (Capacitor 9 needs Node 24 or newer.) Check it in Terminal with `node -v`.
3. Get the code:
   ```bash
   git clone https://github.com/Quintessential-Baker/kitchen-core-kms.git
   cd kitchen-core-kms
   npm install
   ```
4. In Xcode, open **Settings → Accounts**, click **+**, and sign in with your Apple Developer account.

## Part 2: Run the app on your iPhone or iPad

1. If the old SA Kitchen app is on the device from an Xcode build, delete it first, so you start clean.
2. In Terminal, in the project folder, run:
   ```bash
   npm run ios
   ```
   This builds the offline site, copies it into the iOS project, and opens Xcode.
3. In Xcode, click **App** in the left sidebar, choose the **App** target, then the **Signing & Capabilities** tab:
   1. Tick **Automatically manage signing**.
   2. Set **Team** to your developer account.
4. Still on **Signing & Capabilities**, click **+ Capability** and add **Push Notifications**.
5. Plug in your iPhone or iPad. On the device, allow **Developer Mode** if asked (Settings → Privacy & Security → Developer Mode).
6. Pick the device at the top of Xcode and press **▶ Run**.
7. In the app, tap **⚙ Setup**, enter the Supabase Project URL and Publishable Key, and tap **Save & Connect**.
8. When the app asks, allow **Notifications**. Allow the **Camera** the first time you tap **📷 Scan**.

Every time the website code changes, run `npm run sync` (or `npm run ios`) before building again. The app carries its own copy of the site, so changes reach the app only through a new build.

### If the app sticks on a blank or splash screen

1. In Terminal, in the project folder, run `npm run sync`. The app shows nothing if this step was skipped, because Xcode builds whatever was last copied into `ios/App/App/public`.
2. In Xcode, choose **Product → Clean Build Folder**, then press **▶ Run** again.
3. If a red box appears at the bottom of the screen, take a screenshot of it and send it.
4. To see the full console:
   1. On the iPhone, open **Settings → Apps → Safari → Advanced** and turn on **Web Inspector**.
   2. On the Mac, open **Safari → Settings → Advanced** and tick **Show features for web developers**.
   3. With the app running, open Safari's **Develop** menu, choose your iPhone, then **localhost**. The **Console** tab shows any errors.

## Part 3: Turn on push alerts (Apple key + Supabase)

1. Go to <https://developer.apple.com/account/resources/authkeys/list>. If you already made a "KMS Push" key for SA Kitchen, reuse it and skip to step 4.
2. Otherwise click **+**, name it "KMS Push", tick **Apple Push Notifications service (APNs)**, then **Continue → Register**.
3. **Download** the `.p8` file (Apple lets you download it only once) and note the **Key ID**.
4. Note your **Team ID** (top right of the developer site, or **Membership details**).
5. In the Supabase dashboard for the Kitchen Core project, open **SQL Editor**, paste the contents of `supabase/push_notifications.sql`, and click **Run**.
6. In Supabase, open **Edge Functions → Secrets** and add:

   | Name | Value |
   | --- | --- |
   | `APNS_KEY_ID` | Key ID from step 3 |
   | `APNS_TEAM_ID` | Team ID from step 4 |
   | `APNS_PRIVATE_KEY` | The whole text of the `.p8` file, including the BEGIN/END lines |
   | `APNS_BUNDLE_ID` | `com.quintessentialbaker.butlerkms` |
   | `APNS_ENV` | `development` while testing from Xcode; change to `production` for TestFlight and the App Store |
   | `CRON_SECRET` | Any long random text, such as a password-manager password. Keep a copy for step 9. |

7. Deploy the function. Either install the Supabase CLI and run
   `supabase functions deploy core-daily-alerts --no-verify-jwt --project-ref YOUR-PROJECT-REF`,
   or in the dashboard choose **Edge Functions → Deploy a new function**, name it `core-daily-alerts`, paste in
   `supabase/functions/core-daily-alerts/index.ts`, and turn **off** "Verify JWT" in its settings.
   (The function checks `CRON_SECRET` itself instead.)
8. Send a test alert. Open the app on your phone once first so it saves its device token. Then run this in Terminal:
   ```bash
   curl -X POST "https://YOUR-PROJECT-REF.supabase.co/functions/v1/core-daily-alerts?run=test" \
     -H "x-cron-secret: YOUR-CRON-SECRET"
   ```
   A "Kitchen Core test alert" notification should appear, and the reply should say `"sent":1`.
9. Schedule the daily alerts:
   1. In Supabase, open **Database → Extensions** and turn on **pg_cron** and **pg_net**.
   2. Copy the commented-out block at the bottom of `supabase/push_notifications.sql` into the SQL Editor.
   3. Remove the `-- ` at the start of each line, fill in YOUR-PROJECT-REF and YOUR-CRON-SECRET, and click **Run**.
   The morning alert goes out at 7:00 AM and the temp-log reminder at 1:00 PM in winter (one hour later during daylight saving time).

## Part 4: TestFlight (staff and volunteers)

1. If SA Kitchen is already in App Store Connect under this bundle ID, use that app record. Otherwise go to
   <https://appstoreconnect.apple.com> → **Apps → + → New App**, choose iOS, name **Salvation Army KMS**,
   bundle ID `com.quintessentialbaker.butlerkms`, and a SKU such as `sa-butler-kms`.
2. In Xcode, set the device at the top to **Any iOS Device (arm64)**, then **Product → Archive**.
   The version is already set to 2.0, so it is newer than any SA Kitchen build.
3. When the Organizer window opens, click **Distribute App → App Store Connect → Upload**.
4. After about 15 minutes the build appears in App Store Connect under **TestFlight**. Testers who had SA Kitchen get it as an update.
5. Add testers:
   - **Internal testers** (up to 100 people on your developer team): no review needed.
   - **External testers** (up to 10,000 people): add a group, then share the public TestFlight link. The first build gets a short Apple review.
6. Set `APNS_ENV` to `production` in Supabase (TestFlight builds use Apple's production push service).

## Part 5: App Store release

1. In App Store Connect, fill in the description, keywords, support URL, privacy policy URL, and screenshots (6.9" iPhone and 13" iPad sizes).
2. Under **App Privacy**, declare the data the app collects (kitchen records and device push tokens).
3. Under **App Review Information**, explain that the app connects to the kitchen's own Supabase project, and give Apple a test Project URL and key so the reviewer can see the screens.
4. Attach your written permission from The Salvation Army to use its name and marks, in **App Review Information → Notes / Attachment**.
5. Choose the build and click **Submit for Review**.
6. While the app is for staff and volunteers only, consider asking for **unlisted distribution**
   (<https://developer.apple.com/support/unlisted-app-distribution/>). The app stays off search, and only people with the link can install it.

## App icon and splash screen

The icon and splash use the same red "SA KITCHEN" design as the website icon (`icon.svg`). To change them:

1. Put a 1024×1024 PNG icon (no transparency) at `assets/icon.png`, and optionally a 2732×2732 `assets/splash.png`.
2. Run `npx @capacitor/assets generate --ios`.
3. Run `npm run sync`.

## Known limits

- **The home-screen name is shortened.** iOS fits about 12 characters under an icon, so "Salvation Army KMS" shows as "Salvation Ar…". The full name shows in Settings, Spotlight search and the App Store. To change it, edit `CFBundleDisplayName` in `ios/App/App/Info.plist`.
- **Kitchen data needs a connection.** The app opens offline, but inventory, menus, tags and logs load from and save to Supabase, the same as the website.
- **Alerts go to every registered device.** There are no user accounts, so every iPhone or iPad that allowed notifications gets the same alerts.
- **Android** isn't set up yet.
