import { execFileSync } from 'child_process'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { describe, expect, it } from 'vitest'
import { nativeWindowHandleToBigInt, parseDesktopLayerStatus } from '../src/main/windowsDesktopLayer'

describe('Windows desktop layer bridge', () => {
  it('reads 32-bit and 64-bit Electron window handles', () => {
    const handle32 = Buffer.alloc(4)
    handle32.writeUInt32LE(0x1234abcd)
    expect(nativeWindowHandleToBigInt(handle32)).toBe(0x1234abcdn)

    const handle64 = Buffer.alloc(8)
    handle64.writeBigUInt64LE(0x12345678abcdef01n)
    expect(nativeWindowHandleToBigInt(handle64)).toBe(0x12345678abcdef01n)
  })

  it('parses the final JSON status line from PowerShell output', () => {
    const output = [
      'diagnostic output',
      '{"supported":true,"attached":true,"parentClass":"Progman","hostClass":"Progman"}'
    ].join('\r\n')

    expect(parseDesktopLayerStatus(output)).toMatchObject({
      supported: true,
      attached: true,
      parentClass: 'Progman',
      hostClass: 'Progman'
    })
  })

  it('attaches non-raised desktops to the SHELLDLL_DefView host and checks Z-order', () => {
    const source = readFileSync(resolve(__dirname, '../src/main/windowsDesktopLayer.ts'), 'utf8')
    const match = source.match(/const WINDOWS_DESKTOP_BRIDGE = String\.raw`([\s\S]*?)`\r?\n/)
    expect(match).not.toBeNull()
    const bridge = match![1]

    expect(bridge).toContain('return ShellHost != IntPtr.Zero ? ShellHost : progman;')
    expect(bridge).toContain('IsAboveSibling($Widget, [StudyDesk.DesktopLayer]::ShellView)')
    expect(bridge).toContain('[StudyDesk.DesktopLayer]::EnablePerMonitorDpi()')

    if (process.platform === 'win32') {
      const probe = `${bridge}\n[StudyDesk.DesktopLayer]::EnablePerMonitorDpi()\n$h = [StudyDesk.DesktopLayer]::FindDesktopHost()\n[pscustomobject]@{ host = Format-Handle $h; shellViewParent = Format-Handle ([StudyDesk.DesktopLayer]::GetParent([StudyDesk.DesktopLayer]::ShellView)) } | ConvertTo-Json -Compress`
      const encoded = Buffer.from(probe, 'utf16le').toString('base64')
      const out = execFileSync(
        'powershell.exe',
        ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
        { encoding: 'utf8', windowsHide: true, timeout: 12_000 }
      ).trim()
      const result = JSON.parse(out) as { host: string; shellViewParent: string }
      expect(result.host).not.toBe('0x0')
      expect(result.host).toBe(result.shellViewParent)
    }
  })
})
