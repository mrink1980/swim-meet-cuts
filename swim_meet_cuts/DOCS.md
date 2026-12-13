# Swim Meet Cuts

A phone app for swim parents:

- **Cuts**: each swimmer's best short course yard times against the CT Swimming 2026–27 Age Group standards and the ISCA 2027 East Coast Elite Showcase standards. It shows which cuts are made, which are within 3%, and the closest next targets.
- **Meets**: the timetable for each meet, with each swimmer's sessions and arrival times.
- **Swimmers**: names, birthdays and gender. Age groups are worked out from the birthday and each championship's age-up date.
- **Standards**: the cut tables. Tap any cut to correct it, and change the date that ages are counted on.

All data is stored on the Pi in `/data/swimcuts.json` and is included in Home Assistant backups.

## Opening it

- **In Home Assistant**: use "Swim Cuts" in the sidebar.
- **On your phone over Tailscale**: go to `http://<your-pi's-tailscale-name>:8099`, then choose **Add to Home Screen** (Safari: Share → Add to Home Screen; Chrome: ⋮ → Add to Home screen). It opens full-screen with its own icon.

## Configuration

| Option | What it does |
|---|---|
| `anthropic_api_key` | Optional. When set, the Meets tab can read a coach's email and turn it into a schedule. Create a key at platform.claude.com → API keys. API usage is billed separately from a Claude.ai subscription. |
| `model` | Model used for emails. `claude-haiku-5-5` (default) costs well under a cent per email; `claude-sonnet-5-5` is stronger. |

After changing options, restart the add-on.

The key stays on the Pi. The app's web page never sees it; only the add-on's server sends it to Anthropic.

## Notes on the cut tables

- The cut times were read automatically from the official PDFs. Cuts marked with a red `*` had unclear layout on the source sheet, so check them. The Standards tab links each official PDF.
- ISCA standards are loaded only for girls 13–14 and boys 11–12.
- CT has not posted the 2027 SC Age Group Championship dates yet. The age-up date is set to March 11, 2027 as a placeholder; change it on the Standards tab.

## Port

The add-on listens on port 8099 for direct access. If that port is taken, change it in the add-on's Network section.
