# Privacy

Stroom has no account, no ads, no analytics and no server of its own. Your library, settings, log and what you watch stay on your PC, in `%APPDATA%\Stroom Desktop` and `%LOCALAPPDATA%\Stroom Desktop`. Passwords that Stroom makes for qBittorrent and for your TV are encrypted with your Windows account.

Some features ask other services for something. Those services then also see your internet address.

| When | Who | What they receive |
|---|---|---|
| Finding covers and descriptions of films | Cinemeta, Metahub, Wikipedia, Wikidata | The title or IMDb number |
| Finding details of games | Steam, Microsoft Store, Wikipedia | The game's name or number, your language and country |
| You search for subtitles online | OpenSubtitles, through Stremio | The IMDb number |
| Showing free classics, or searching | Internet Archive | Your search words |
| You turned on torrent sites | Knaben, and the sources you add in Prowlarr | Your search words |
| Checking for a new version when Stroom opens and every six hours, and fetching it when you press Update | GitHub | Nothing about you |
| You choose to add Prowlarr | GitHub | Nothing about you |
| You turned on Watch on TV | Devices on your own network | Stroom and the name of your PC. Opening films requires the password |

**Turning it off.** In Settings you can switch off online covers and details, the check for new versions and torrent sites. Subtitles are only looked up when you ask.

**VPN.** If you choose a VPN in Settings, qBittorrent uses only that connection. The requests in the table above come from Stroom itself and follow your normal Windows connection.

**Torrents.** Others who share the same torrent can see the internet address you download with. That is how torrents work.

**Removing everything.** The uninstaller asks whether your library and settings should go too. Your films are never deleted by it.
