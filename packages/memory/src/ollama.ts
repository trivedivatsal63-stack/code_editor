export interface OllamaClientOptions {
  baseUrl?: string
  embeddingModel?: string
}

/**
 * Thin client for a local Ollama instance, used only for embeddings (nomic-embed-text) that
 * back vector recall. The reasoning step (consolidating chat turns into facts/prefs/decisions)
 * is done through OpenCode itself — see the `reasoner` passed into MemoryStore — so it uses
 * whatever provider/model OpenCode is already configured with instead of a separate local model.
 */
export class OllamaClient {
  readonly baseUrl: string
  readonly embeddingModel: string

  constructor(opts: OllamaClientOptions = {}) {
    this.baseUrl = opts.baseUrl ?? "http://127.0.0.1:11434"
    this.embeddingModel = opts.embeddingModel ?? "nomic-embed-text"
  }

  async isAvailable(): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/api/tags`, { signal: AbortSignal.timeout(2000) })
      return res.ok
    } catch {
      return false
    }
  }

  async embed(text: string): Promise<number[]> {
    const res = await fetch(`${this.baseUrl}/api/embeddings`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: this.embeddingModel, prompt: text })
    })
    if (!res.ok) throw new Error(`ollama embeddings failed: ${res.status} ${await res.text()}`)
    const data = (await res.json()) as { embedding: number[] }
    return data.embedding
  }
}
