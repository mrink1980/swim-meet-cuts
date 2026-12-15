# Drop Zone

A phone app for swim parents:

- **Cuts**: each swimmer's best short course yard times against the CT Swimming 2026–27 Age Group standards and the ISCA 2027 East Coast Elite Showcase standards. It shows which cuts are made, which are within 3%, and the closest next targets.
- **Meets**: the timetable for each meet, with each swimmer's sessions and arrival times.
- **Swimmers**: names, birthdays and gender. Age groups are worked out from the birthday and each championship's age-up date.
- **Standards**: the cut tables. Tap any cut to correct it, and change the date that ages are counted on.

All data is stored on the Pi in `/data/swimcuts.json` and is included in Home Assistant backups.

## Best times from CT Swimming

Each swimmer can be linked to their record in CT Swimming's FAST times database:

1. On the **Swimmers** tab, tap **Link to CT Swimming**. The app searches FAST by last name and shows the matches with their team codes; pick the right swimmer.
2. On the **Cuts** tab, tap **Update from CT Swimming** whenever you want fresh times.

Only short course yard times are used. A FAST time replaces yours when it is faster or when you have no time for that event. If you typed in a faster time yourself (for example from a meet CT Swimming hasn't loaded yet), yours is kept. The app contacts CT Swimming only when you tap the button.

## Team records

The **Records** tab compares a swimmer's best times with the Soundview YMCA Stingrays short course team records (individual events, typed from the record board at the pool). It opens on the swimmer's current age group; tap 10 & U, 11-12, 13-14 or Senior to see the others. Only times and dates are stored, not record holders' names. When the board changes, update `REC` in `app/public/index.html`.

## State rank

**State rank** (Cuts tab) checks CT Swimming's Top Times list for each event the swimmer has a time in: this season (since Sep 1), their current CT age group and gender.

- In the top 50: a red badge such as **#12 in CT** (ties are marked).
- Not in the top 50: the 50th-place time (**top-50 cut**) and, if their best this season is known, how far off it is.

CT Swimming lists at most 50 swimmers per event, so a rank below 50 isn't available. The check takes about 15 seconds and runs only when you tap the button. Only the rank and the cut time are saved, not other swimmers' names.

## Opening it

- **In Home Assistant**: use "Drop Zone" in the sidebar.
- **On your phone, anywhere**: with the `tailscale` option on (the default), the app gets its own Tailscale device and HTTPS address, `https://swimcuts.<your-tailnet>.ts.net`. Open it in Safari or Chrome, then choose **Add to Home Screen** (Safari: Share → Add to Home Screen; Chrome: ⋮ → Add to Home screen). It opens full-screen with its own icon.

### First start with Tailscale

1. Your tailnet needs **MagicDNS** and **HTTPS Certificates** turned on (Tailscale admin console → DNS). If Doodoo List already works over Tailscale, they are on.
2. Start the app and open its **Log** tab. Tap the `To authenticate, visit:` link and approve the device.
3. The log then shows `Drop Zone is ready at https://swimcuts.<tailnet>.ts.net`. Open that address on any phone that has the Tailscale app.

This is a separate Tailscale device from Doodoo List and from the Tailscale app for Home Assistant, so neither is affected.

## Configuration

| Option | What it does |
|---|---|
| `tailscale` | Gives the app its own device on your tailnet with an HTTPS address. |
| `tailscale_hostname` | Device name. Default `swimcuts`. |
| `tailscale_authkey` | Optional. Leave it empty and use the login link in the **Log** tab instead. |
| `anthropic_api_key` | Optional. When set, the Meets tab can read a coach's email and turn it into a schedule. Create a key at platform.claude.com → API keys. API usage is billed separately from a Claude.ai subscription. |
| `model` | Model used for emails. `claude-haiku-5-5` (default) costs well under a cent per email; `claude-sonnet-5-5` is stronger. |

After changing options, restart the add-on.

The key stays on the Pi. The app's web page never sees it; only the add-on's server sends it to Anthropic.

## Notes on the cut tables

- The CT cuts have been checked against the official PDF. The ISCA cuts were read automatically; the two marked with a red `*` (boys 100 IM) had unclear layout on the source sheet, so check them. The Standards tab links each official PDF.
- If a sheet has no cut for an event (for example, CT has no 100 IM for 13–14), the Standards tab shows "no cut · add". Tap it to enter your own cut, and tap again to change or delete it.
- ISCA standards are loaded only for girls 13–14 and boys 11–12.
- CT has not posted the 2027 SC Age Group Championship dates yet. The age-up date is set to March 11, 2027 as a placeholder; change it on the Standards tab.

## Port

Port 8099 also works on your home Wi-Fi at `http://<home-assistant-ip>:8099`. If that port is taken, change it in the app's Network section. Don't forward it to the internet; use Tailscale for access away from home.
