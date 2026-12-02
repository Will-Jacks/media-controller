import { networkInterfaces } from 'node:os';

/** Interfaces virtuais que normalmente não são a rede Wi-Fi/cabo de casa. */
const VIRTUAL_IFACE =
  /^(docker|br-|veth|virbr|vmnet|vboxnet|utun|tun|tap|zt|vEthernet|WSL|Hyper-V|VirtualBox|VMware)/i;

const isPrivate = (ip: string) =>
  /^10\./.test(ip) || /^192\.168\./.test(ip) || /^172\.(1[6-9]|2\d|3[01])\./.test(ip);

/** Tailscale usa a faixa CGNAT 100.64.0.0/10. */
export const isTailscale = (ip: string) =>
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ip);

export interface LocalAddress {
  iface: string;
  address: string;
}

/**
 * IPs IPv4 desta máquina, do mais provável (rede local de casa) para o menos
 * provável (Tailscale, interfaces virtuais).
 */
export function getLocalAddresses(
  ifaces: ReturnType<typeof networkInterfaces> = networkInterfaces(),
): LocalAddress[] {
  const result: (LocalAddress & { rank: number })[] = [];
  for (const [iface, infos] of Object.entries(ifaces)) {
    for (const info of infos ?? []) {
      if (info.family !== 'IPv4' || info.internal) continue;
      let rank = 3;
      if (isPrivate(info.address) && !VIRTUAL_IFACE.test(iface)) rank = 0;
      else if (isTailscale(info.address)) rank = 1;
      else if (isPrivate(info.address)) rank = 2;
      result.push({ iface, address: info.address, rank });
    }
  }
  return result
    .sort((a, b) => a.rank - b.rank)
    .map(({ iface, address }) => ({ iface, address }));
}
