// A small forward proxy that every yt-dlp and ffmpeg request goes through.
// It refuses connections to private or internal addresses at the moment of
// connecting, so a public link cannot redirect the server into its own
// network (for example the cloud provider's metadata service).
import { createServer, request as httpRequest, IncomingMessage, ServerResponse } from 'node:http'
import { connect, isIP, Socket } from 'node:net'
import { lookup } from 'node:dns/promises'
import { isPrivateAddress } from './guard'

async function resolvePublic(host: string): Promise<string> {
  const bare = host.replace(/^\[|\]$/g, '')
  const addrs = isIP(bare) ? [{ address: bare }] : await lookup(bare, { all: true })
  const ok = addrs.find((a) => !isPrivateAddress(a.address))
  if (!ok || addrs.some((a) => isPrivateAddress(a.address))) throw new Error('blocked')
  return ok.address
}

/** Start the proxy on a random local port. Resolves with its address for yt-dlp's --proxy. */
export function startEgressProxy(): Promise<string> {
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    // Plain-HTTP requests arrive with an absolute URL.
    let target: URL
    try {
      target = new URL(req.url ?? '')
    } catch {
      res.writeHead(400).end()
      return
    }
    resolvePublic(target.hostname)
      .then((ip) => {
        const up = httpRequest(
          { host: ip, port: target.port || 80, path: target.pathname + target.search, method: req.method, headers: { ...req.headers, host: target.host }, setHost: false },
          (r) => {
            res.writeHead(r.statusCode ?? 502, r.headers)
            r.pipe(res)
          }
        )
        up.on('error', () => res.writeHead(502).end())
        req.pipe(up)
      })
      .catch(() => res.writeHead(403).end('Blocked'))
  })
  // HTTPS goes through CONNECT tunnels.
  server.on('connect', (req: IncomingMessage, client: Socket, head: Buffer) => {
    const m = /^\[?([^\]]+?)\]?:(\d+)$/.exec(req.url ?? '')
    if (!m) return client.end('HTTP/1.1 400 Bad Request\r\n\r\n')
    const [, host, port] = m
    resolvePublic(host)
      .then((ip) => {
        const up = connect(Number(port), ip, () => {
          client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
          if (head.length) up.write(head)
          up.pipe(client)
          client.pipe(up)
        })
        up.on('error', () => client.destroy())
        client.on('error', () => up.destroy())
      })
      .catch(() => client.end('HTTP/1.1 403 Forbidden\r\n\r\n'))
  })
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      resolve(`http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`)
    })
  })
}
