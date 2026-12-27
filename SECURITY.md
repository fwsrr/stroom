# Security

Please report a vulnerability privately, through **Security > Report a vulnerability** on the GitHub page of this project. Do not open a public issue for it. Only the latest version gets fixes.

## How Stroom is set up

- The window runs in Chromium's sandbox, with context isolation, without Node.js, and with a strict content security policy. It loads no pages from the internet.
- qBittorrent listens only on this PC (`127.0.0.1`), with a random password that is stored encrypted.
- Watch on TV is off until you turn it on. It is read-only, needs a password, slows down guessing, and answers only devices on your home network. It uses HTTP without encryption, so use it only on a network you trust.
- mpv and Prowlarr are checked against a known or published SHA-256 before use.
- The installer is **not signed with a certificate** yet. Windows will say that the publisher is unknown. Every release lists SHA-256 checksums in `SHA256SUMS.txt`:

```powershell
Get-FileHash .\Stroom-Desktop-Setup-0.8.0.exe
```
