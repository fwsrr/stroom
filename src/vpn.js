// Welke netwerkverbindingen zijn een VPN? Stroom zet qBittorrent vast op de gekozen verbinding, dan gaat er niks buitenom.
const KNOWN = [[/nord/i, 'NordVPN'], [/proton/i, 'Proton VPN'], [/mullvad/i, 'Mullvad'], [/surfshark/i, 'Surfshark'], [/express ?vpn/i, 'ExpressVPN'], [/windscribe/i, 'Windscribe'], [/cyberghost/i, 'CyberGhost'], [/ivpn/i, 'IVPN'], [/airvpn|eddie/i, 'AirVPN'], [/private ?internet|\bpia\b|wgpia/i, 'Private Internet Access'], [/tailscale/i, 'Tailscale'], [/openvpn/i, 'OpenVPN'], [/wireguard/i, 'WireGuard']]
const LIKE = /vpn|\bwg|\btun|\btap|wintun|wireguard/i
const known = name => KNOWN.find(([r]) => r.test(name))?.[1]
const label = name => known(name) || name
const isVpn = name => !!known(name) || LIKE.test(name)

// list: wat qBittorrent aanbiedt. live: os.networkInterfaces(). now: wat er nu gekozen is.
function choices(list, live, now) {
  const names = [...new Set([...list.map(n => n.name), ...now ? [now] : []])]
  return names.filter(n => n && (n === now || (!/\*|loopback|bluetooth/i.test(n) && (isVpn(n) || live[n]))))
    .map(name => ({ name, label: label(name), vpn: isVpn(name), up: !!live[name]?.some(a => a.family === 'IPv4' && !a.address.startsWith('169.254.')) }))
    .sort((a, b) => b.vpn - a.vpn || b.up - a.up || a.label.localeCompare(b.label))
}
module.exports = { label, isVpn, choices }
