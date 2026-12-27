<div align="center">

<img src="build/icon.png" width="104" alt="">

# Stroom

**A calm home for your films, series and games on Windows.**<br>
With a lightning-fast player of its own, streaming to your Apple TV, and downloads through qBittorrent.

[**Download**](https://github.com/fwsrr/stroom/releases) &emsp; [Install](#install) &emsp; [Privacy](PRIVACY.md) &emsp; [Build it yourself](#build-it-yourself) &emsp; [Nederlands](README.nl.md)

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/en/films-dark.webp"><img src="docs/en/films-light.webp" width="100%" alt="The film library: covers in a grid, with one film still downloading and one half watched"></picture>

</div>

## Your films, with the right cover

Point Stroom at a folder. It recognises films and series from their file names and finds the cover, the story and the cast. It remembers where you stopped and what you have seen. A film that is still downloading fills with colour from the bottom.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/en/film-dark.webp"><img src="docs/en/film-light.webp" width="100%" alt="The page of a film, with a button to continue watching, the story and the cast"></picture>

## The player is the best part

Dragging through a film usually means a stuttering picture and a guess where you will land. Not here. Touch the timeline and it unfolds into a strip of pictures from the film. Drag, and the film itself comes along at once, with picture and sound. It is ridiculously fast, and very hard to stop doing.

<img src="docs/en/player.webp" width="100%" alt="The player with the timeline opened into a strip of pictures and a preview of the spot under the mouse">

**Only in Stroom: the film strip.** This timeline was designed and built for Stroom. Drag along it to fly through a whole film, then lift your mouse while dragging and it zooms in, step by step, until you land on exactly the moment you meant.

**The full quality of your file.** 4K, HDR, HEVC and AV1, with lossless sound from TrueHD, DTS-HD and FLAC. Nothing is converted or squeezed first. Underneath is [mpv](https://mpv.io), one of the best video engines there is, so nearly every file simply plays.

**Everything else one click away.** Subtitles, audio, speed and picture, chapters, a small window that stays on top, and a search for missing subtitles online. When you just watch, all of it disappears.

<details>
<summary>The subtitle panel</summary>
<br>

<img src="docs/en/subtitles.webp" width="100%" alt="The player with the list of subtitles open">

</details>

## Your games next to them

Games from Steam, Xbox and Epic, with your hours from Steam. Click a cover to start.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/en/games-dark.webp"><img src="docs/en/games-light.webp" width="100%" alt="The games library, sorted by hours played"></picture>

## And the rest

<table>
<tr>
<td width="50%" valign="top">

### Watch on TV

Puts your films on your own Wi-Fi, read-only and behind a password. Infuse on an Apple TV plays them in original quality.

</td>
<td width="50%" valign="top">

### Storage

See what takes up space and clear what you have watched. Stroom says so beforehand when a film is too big for the Recycle Bin.

</td>
</tr>
<tr>
<td><picture><source media="(prefers-color-scheme: dark)" srcset="docs/en/tv-dark.webp"><img src="docs/en/tv-light.webp" width="100%" alt="The Watch on TV window with the details to fill in on your Apple TV"></picture></td>
<td><picture><source media="(prefers-color-scheme: dark)" srcset="docs/en/storage-dark.webp"><img src="docs/en/storage-light.webp" width="100%" alt="The storage page with a coloured bar and the largest films first"></picture></td>
</tr>
</table>

<table>
<tr>
<td width="50%" valign="top">

### Downloads

Runs qBittorrent out of sight. Choose your VPN once and downloads use only that connection. If it drops, everything stops.

</td>
<td width="50%" valign="top">

### Search

Finds free films in the Internet Archive. Torrent sites are off until you turn them on yourself.

</td>
</tr>
<tr>
<td><picture><source media="(prefers-color-scheme: dark)" srcset="docs/en/downloads-dark.webp"><img src="docs/en/downloads-light.webp" width="100%" alt="Two downloads in progress"></picture></td>
<td><picture><source media="(prefers-color-scheme: dark)" srcset="docs/en/search-dark.webp"><img src="docs/en/search-light.webp" width="100%" alt="Search results for Buster Keaton from the Internet Archive"></picture></td>
</tr>
</table>

<table>
<tr>
<td width="50%" valign="top">

### Easy to start

A short welcome asks for your language and size, and sets up a folder for your films and downloads. You can choose another one. After that, help is always under the question mark.

</td>
<td width="50%" valign="top">

### Updates with one button

Stroom tells you when there is a new version. One click fetches it, installs it and opens Stroom again, with a short overview of what is new.

</td>
</tr>
<tr>
<td><picture><source media="(prefers-color-scheme: dark)" srcset="docs/en/welcome-dark.webp"><img src="docs/en/welcome-light.webp" width="100%" alt="The welcome window with a choice of language and size"></picture></td>
<td><picture><source media="(prefers-color-scheme: dark)" srcset="docs/en/update-dark.webp"><img src="docs/en/update-light.webp" width="100%" alt="The message about a new version, with the button Update now"></picture></td>
</tr>
</table>

<table>
<tr>
<td width="50%" valign="top">

### Settings

Language, appearance, VPN, speed, preferred audio and subtitles, and what Stroom may ask the internet.

</td>
<td width="50%" valign="top">

### Five languages

English, Dutch, German, French and Spanish. Stroom follows Windows, or you choose. Light and dark follow along too.

</td>
</tr>
<tr>
<td><picture><source media="(prefers-color-scheme: dark)" srcset="docs/en/settings-dark.webp"><img src="docs/en/settings-light.webp" width="100%" alt="The settings page"></picture></td>
<td><picture><source media="(prefers-color-scheme: dark)" srcset="docs/nl/films-dark.webp"><img src="docs/nl/films-light.webp" width="100%" alt="The same film library in Dutch"></picture></td>
</tr>
</table>

## Install

You need Windows 10 or 11 (64-bit). For downloads you also need [qBittorrent 5](https://www.qbittorrent.org/download). Everything else works without it.

1. Get the installer from [Releases](https://github.com/fwsrr/stroom/releases) and open it. You don't need administrator rights.
2. Windows may say the publisher is unknown, because the installer has no paid certificate yet. You can compare the file with `SHA256SUMS.txt`.
3. Follow the welcome. Stroom creates a `Stroom Films` folder next to the app for your films and downloads, or uses the one you choose. From then on Stroom keeps itself up to date, one click at a time.

Removing Stroom turns qBittorrent back into a regular program and asks whether your library should go too. Your films always stay.

> [!IMPORTANT]
> Stroom hosts nothing. Much of what is on torrent sites is protected by copyright. Only download what you are allowed to. That is your own responsibility.

## Privacy

No account, no ads, no tracking. [PRIVACY.md](PRIVACY.md) lists exactly which services Stroom asks for something, and what they receive.

## Build it yourself

With Node 22 or newer:

```powershell
npm ci
npm run mpv
npm start
```

`npm run dist` makes the installer, in `dist/`. A development build keeps its data in `test-profile/` and refuses to delete anything outside it. GitHub installs, links, updates and removes every version on a clean Windows.

<details>
<summary>Releasing a version</summary>
<br>

1. Raise the version in `package.json`, and add it to `CHANGELOG.md` and `src/news.json` (what people see after updating, in every language). `npm test` fails if the news is missing.
2. Commit, then `git tag v1.2.3` and `git push origin main v1.2.3`.

GitHub builds it and tests it, including a real update from this version to the next. Only when everything passes is the release published, and everyone with an older version gets the message. Updates are found through the public releases page, so this needs a public repository.

</details>

<details>
<summary>All tests</summary>
<br>

| Command | What it checks |
|---|---|
| `npm test` | Recognising titles, the TV server, settings, linking qBittorrent, and that every language is complete |
| `npx electron . --demo --talen` | Every setting, and every screen in every language, for cut-off or untranslated text |
| `npx electron . --demo --hallo --taal=nl` | The opening animation, welcome, help, news and updating, with a stand-in updater |
| `npx electron . --demo --klik --taal=nl` | The library, by really clicking |
| `npx electron . --demo --opslag --taal=nl` | Storage and deleting |
| `npx electron . --demo --tv --taal=nl` | Watch on TV |
| `npx electron . --test --live --taal=nl` | Really downloading, with free films and a separate qBittorrent profile |
| `npx electron . --test --zoek --taal=nl` | Searching, with a real VPN |
| `node tools/pakket.mjs uitgepakt <exe>` | The packaged app |

For `--live` and `--zoek`, run `node tools/test-profile.mjs start` first. Both expect NordVPN. The player test (`--demo --speler`) needs film files of your own. The pictures on this page come from `tools/fotos.js` and `tools/fotos.py`. The comments in the code and the tests are in Dutch.

</details>

<details>
<summary>Adding a language</summary>
<br>

Copy `src/locales/en.json`, translate the values, and add the language to `src/i18n.js` and `electron-builder.yml`. `npm test` tells you what is missing.

</details>

## Licence

Stroom's own code is [MIT](LICENSE). The installer also contains [mpv](https://mpv.io) (GPL), [Electron](https://www.electronjs.org) (MIT), [electron-updater](https://www.electron.build) (MIT) and [Mona Sans](https://github.com/github/mona-sans) (OFL). See [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt). Built together with Claude.

<sub>The pictures show an example library. Covers and names belong to their owners and are not part of the licence. The film in the player is <a href="https://durian.blender.org">Sintel</a>, © Blender Foundation, CC BY 3.0. Stroom is not affiliated with qBittorrent, mpv, Infuse, Apple, or any other name mentioned here.</sub>
