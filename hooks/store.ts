/** Claude Code names the JSON store by the id of the plugin load, including its marketplace. */
export async function storeFile(configDir: string, pluginId: string): Promise<string | undefined> {
  if (!/^[\w.-]+@[\w.-]+$/.test(pluginId)) return undefined
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pluginId)))
  const suffix = Array.from(hash.slice(0, 6), byte => byte.toString(16).padStart(2, '0')).join('')
  return `${configDir}/plugins/store/${pluginId.replace('@', '_')}-${suffix}.json`
}

/** A single read sees one whole store. Writes still use the host's locking store API. */
export function parseStore(text: string): Map<string, unknown> | undefined {
  try {
    const data: unknown = JSON.parse(text)
    if (data && typeof data === 'object' && !Array.isArray(data)) return new Map(Object.entries(data))
  } catch {
    // A missing, unreadable or incompatible snapshot leaves the normal API in use.
  }
  return undefined
}
