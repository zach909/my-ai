# NeuroClaw on an iPhone

There are two ways. The **app** runs NeuroClaw on the iPhone itself. The **web app** shows the NeuroClaw that runs on your
computer.

## The app

A real iPhone app (`mobile/ios`). The computer's own engine and server run inside it, as in the Android app, so it needs no
computer and no Safari. iOS stops an app that is not on the screen, so it answers only while it is open. Its network is
NeuroClaw's own ([OWN_NETWORK.md](OWN_NETWORK.md)); Kimi is too large for a phone.

Apple installs an app only when it is signed with somebody's Apple account. No code can go around that. Two ways to sign:

### Without a Mac: TestFlight

This needs the paid [Apple Developer Program](https://developer.apple.com/programs/). GitHub's Macs do the building.

1. Join the program with your Apple ID, on the iPhone or on the web.
2. On [App Store Connect](https://appstoreconnect.apple.com), under **Users and Access > Integrations > App Store Connect
   API**, make a team key with the **Admin** role (signing in the cloud needs it). Download the `.p8` file: Apple gives it once.
3. In the GitHub repository, under **Settings > Secrets and variables > Actions**, add four secrets. Do not send them to
   anyone or put them in a file of the project:

   | Secret | What it is |
   | --- | --- |
   | `APPLE_TEAM_ID` | the 10 characters under Membership details on developer.apple.com |
   | `APPLE_API_KEY_ID` | the key's ID, in the list of keys |
   | `APPLE_API_ISSUER_ID` | the Issuer ID above that list |
   | `APPLE_API_KEY_P8` | everything inside the `.p8` file |

4. On developer.apple.com, under **Identifiers**, add the app ID `ai.neuroclaw.NeuroClaw` with HealthKit and HomeKit on.
   Then in App Store Connect, under **Apps**, add a new iOS app with that ID.
5. In GitHub, run **Actions > iPhone app > Run workflow**. It builds, signs and sends the app.
6. In App Store Connect, open the app's **TestFlight** page, answer Apple's question about encryption, and add yourself as an
   internal tester. Install Apple's **TestFlight** app on the iPhone and open NeuroClaw there. A TestFlight build works for 90
   days; run the workflow again for a new one.

This workflow has not been run with a real Apple account yet, so the first run may need a fix.

### With a Mac

Xcode can put the app on your own iPhone with a free Apple ID, but it stops opening after 7 days until you install it again.
Steps: [mobile/README.md, section 3](../mobile/README.md#3-iphone).

## The web app

NeuroClaw runs on your computer. The iPhone shows it full screen, from its own icon, with no App Store and no browser
bars. The AI does not run on the phone, so the computer has to be on and on the same Wi-Fi.

### Put it on the Home Screen

1. On the computer, close the NeuroClaw app (so the AI is not loaded twice), then in the project folder run:

   ```
   node --run phone
   ```

   When it is ready it prints one or more addresses, such as `http://my-pc.local:7861`, and the first time a setup code.
   Add `--quiet` to keep it running after the terminal is closed (`node --run phone -- --stop` stops it; the addresses and the
   code are then in `~/.neuroclaw/logs/phone.log`).
2. On the iPhone, on the same Wi-Fi, open the first address in **Safari**. If it does not open, try the next one.
3. The first time, type the setup code and choose a password. After that, log in with the password.
4. Tap **Share**, then **Add to Home Screen**, then **Add**. If there is an **Open as Web App** switch, leave it on.
5. Open NeuroClaw from its icon. It may ask for the password once more: the icon keeps its own login.

The `.local` address is the better one to install, because it stays the same when the router gives the computer a new
number. If you installed a numbered address and it stops opening, delete the icon and add it again.

### What does not work, and why

- **Away from home.** The address only works on the same network. Do not open the port to the internet: the connection is
  plain http, so the password and the chats would travel readable.
- **With the computer off or asleep.** Safari's own "cannot connect" page shows. The offline page (`/sw.js`) needs https,
  which a home address does not have.
- **Microphone and camera in the page.** Safari gives them only to https pages. The microphone key on the iPhone's own
  keyboard works in the message box.
- **Forgot the password.** On the computer, delete `~/.neuroclaw/remote-access.json` and run `node --run phone` again: it
  prints a new setup code.
- **After the server restarts** you log in again: logins are kept in memory only.
- If a firewall runs on the computer, it has to let port 7861 in from the home network.

## Where it lives

`interface/ambient.ts` (`injectAmbient`: the tags iOS reads, on every page), `interface/platform/routes.ts`
(`/apple-touch-icon.png`), `interface/platform/pwa.ts` (the manifest), `interface/platform/lan-address.ts` (the printed
addresses), `scripts/phone.mjs`. Test: `node --test test/platform/iphone.test.mjs`.

The app: `mobile/ios/NeuroClaw/PhoneServer.swift` (runs the server), `PhoneFiles.swift` (its files), `PhonePageView.swift` (the
screen), `scripts/release/stage-ios.mjs`, `smoke-ios.mjs` and `archive-ios.mjs`, `.github/workflows/iphone.yml`.
