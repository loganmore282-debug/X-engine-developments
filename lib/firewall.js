'use strict';
// Builds the nftables rules: Uganda-only on the VPN port, NAT for the tunnel, and a few safety rules for clients.
const { parseCidr } = require('./ipnet');
const clean = list => [...new Set((list || []).map(parseCidr).filter(Boolean).map(c => c.text))];
function ruleset({ iface, port, subnet, ugOnly, ranges, allow }) {
  const ug = clean(ranges), al = clean(allow);
  const el = l => l.length ? `\n    elements = { ${l.join(', ')} }` : '';
  const geoRule = ugOnly
    ? `udp dport ${port} ip saddr != @ug4 ip saddr != @allow4 drop`
    : `# Uganda-only is OFF: anyone may reach the VPN port`;
  return `add table inet ugvpn
delete table inet ugvpn
table inet ugvpn {
  set ug4 {
    type ipv4_addr
    flags interval
    auto-merge${el(ug)}
  }
  set allow4 {
    type ipv4_addr
    flags interval
    auto-merge${el(al)}
  }
  chain geo {
    type filter hook input priority -20; policy accept;
    ${geoRule}
  }
  chain vpn_in {
    type filter hook input priority -10; policy accept;
    iifname "${iface}" ct state established,related accept
    iifname "${iface}" icmp type echo-request accept
    iifname "${iface}" drop
  }
  chain vpn_fwd {
    type filter hook forward priority -10; policy accept;
    iifname "${iface}" oifname "${iface}" drop
    iifname "${iface}" ip daddr { 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, 169.254.0.0/16, 100.64.0.0/10 } drop
    iifname "${iface}" tcp dport { 25, 465, 587 } drop
  }
  chain nat {
    type nat hook postrouting priority 100; policy accept;
    ip saddr ${subnet} oifname != "${iface}" masquerade
  }
}
`;
}
module.exports = { ruleset, clean };
