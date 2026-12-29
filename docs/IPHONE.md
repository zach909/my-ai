# NeuroClaw on an iPhone (web app)

NeuroClaw runs on your computer. The iPhone shows it full screen, from its own icon, with no App Store and no browser
bars. The AI does not run on the phone, so the computer has to be on and on the same Wi-Fi.

## Put it on the Home Screen

1. On the computer, close the NeuroClaw app (so the AI is not loaded twice), then in the project folder run:

   ```
   bun run phone
   ```

   When it is ready it prints one or more addresses, such as `http://my-pc.local:7861`, and the first time a setup code.
   Add `--quiet` to keep it running after the terminal is closed (`bun run phone --stop` stops it; the addresses and the
   code are then in `~/.neuroclaw/logs/phone.log`).
2. On the iPhone, on the same Wi-Fi, open the first address in **Safari**. If it does not open, try the next one.
3. The first time, type the setup code and choose a password. After that, log in with the password.
4. Tap **Share**, then **Add to Home Screen**, then **Add**. If there is an **Open as Web App** switch, leave it on.
5. Open NeuroClaw from its icon. It may ask for the password once more: the icon keeps its own login.

The `.local` address is the better one to install, because it stays the same when the router gives the computer a new
number. If you installed a numbered address and it stops opening, delete the icon and add it again.

## What does not work, and why

- **Away from home.** The address only works on the same network. Do not open the port to the internet: the connection is
  plain http, so the password and the chats would travel readable.
- **With the computer off or asleep.** Safari's own "cannot connect" page shows. The offline page (`/sw.js`) needs https,
  which a home address does not have.
- **Microphone and camera in the page.** Safari gives them only to https pages. The microphone key on the iPhone's own
  keyboard works in the message box.
- **Forgot the password.** On the computer, delete `~/.neuroclaw/remote-access.json` and run `bun run phone` again: it
  prints a new setup code.
- **After the server restarts** you log in again: logins are kept in memory only.
- If a firewall runs on the computer, it has to let port 7861 in from the home network.

## Where it lives

`interface/ambient.ts` (`injectAmbient`: the tags iOS reads, on every page), `interface/platform/routes.ts`
(`/apple-touch-icon.png`), `interface/platform/pwa.ts` (the manifest), `interface/platform/lan-address.ts` (the printed
addresses), `scripts/phone.mjs`. Test: `node --test test/platform/iphone.test.mjs`.
