import type { Database } from "better-sqlite3"
import { openMemoryDb } from "./db.js"
import { OllamaClient } from "./ollama.js"

export interface Fact {
  key: string
  value: string
}

export interface Decision {
  summary: string
  rationale?: string
}

export interface RecallResult {
  turns: { role: string; content: string; score: number }[]
  facts: Fact[]
  prefs: Fact[]
  decisions: Decision[]
}

function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0
  let normA = 0
  let normB = 0
  const len = Math.min(a.length, b.length)
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i]
    normA += a[i] * a[i]
    normB += b[i] * b[i]
  }
  if (normA === 0 || normB === 0) return 0
  return dot / (Math.sqrt(normA) * Math.sqrt(normB))
}

const CONSOLIDATION_PROMPT = `You maintain long-term memory for a coding assistant. You will be given a batch of recent chat turns between a user and an AI coding agent for one software project.

Extract only durable, reusable information — skip small talk and one-off requests. Respond with STRICT JSON only, no prose, matching this shape:
{
  "facts": [{ "key": "short_snake_case_key", "value": "fact about the PROJECT (architecture, stack, conventions, file locations)" }],
  "prefs": [{ "key": "short_snake_case_key", "value": "a preference the USER expressed about how they like to work" }],
  "decisions": [{ "summary": "a decision that was made", "rationale": "why, if stated" }]
}
If a category has nothing new, return an empty array for it.`

/** Runs the consolidation prompt against a model and returns its raw text reply. Backed by
 *  OpenCode in practice, so it reuses whatever provider/model (including free ones) the app is
 *  already configured with, instead of requiring a separate local reasoning model. */
export type Reasoner = (systemPrompt: string, userContent: string) => Promise<string>

export class MemoryStore {
  private db: Database
  private ollama: OllamaClient
  private reasoner: Reasoner

  constructor(dbPath: string, reasoner: Reasoner, ollama?: OllamaClient) {
    this.db = openMemoryDb(dbPath)
    this.reasoner = reasoner
    this.ollama = ollama ?? new OllamaClient()
  }

  close(): void {
    this.db.close()
  }

  addTurn(sessionId: string, role: "user" | "assistant", content: string): number {
    const info = this.db
      .prepare(`INSERT INTO chat_turns (session_id, role, content, created_at) VALUES (?, ?, ?, ?)`)
      .run(sessionId, role, content, Date.now())
    return Number(info.lastInsertRowid)
  }

  async embedTurn(turnId: number, content: string): Promise<void> {
    if (!(await this.ollama.isAvailable())) return
    try {
      const vector = await this.ollama.embed(content)
      this.db
        .prepare(`INSERT INTO embeddings (turn_id, vector, created_at) VALUES (?, ?, ?)`)
        .run(turnId, JSON.stringify(vector), Date.now())
    } catch (err) {
      console.error("[memory] embedTurn failed", err)
    }
  }

  /** Pre-prompt recall: pulls the most semantically relevant past turns plus all known facts/prefs/decisions. */
  async recall(query: string, k = 5): Promise<RecallResult> {
    const facts = this.getFacts()
    const prefs = this.getPrefs()
    const decisions = this.getDecisions()

    let turns: RecallResult["turns"] = []
    if (await this.ollama.isAvailable()) {
      try {
        const queryVector = await this.ollama.embed(query)
        const rows = this.db
          .prepare(
            `SELECT e.vector, c.role, c.content
             FROM embeddings e JOIN chat_turns c ON c.id = e.turn_id
             ORDER BY e.id DESC LIMIT 500`
          )
          .all() as { vector: string; role: string; content: string }[]

        turns = rows
          .map((row) => ({
            role: row.role,
            content: row.content,
            score: cosineSimilarity(queryVector, JSON.parse(row.vector))
          }))
          .sort((a, b) => b.score - a.score)
          .slice(0, k)
      } catch (err) {
        console.error("[memory] recall embedding failed, falling back to structured memory only", err)
      }
    }

    return { turns, facts, prefs, decisions }
  }

  /** Renders a RecallResult as plain text suitable for prepending to an OpenCode prompt. */
  formatRecallAsContext(recall: RecallResult): string {
    const parts: string[] = []
    if (recall.facts.length) parts.push("Known project facts:\n" + recall.facts.map((f) => `- ${f.key}: ${f.value}`).join("\n"))
    if (recall.prefs.length) parts.push("User preferences:\n" + recall.prefs.map((f) => `- ${f.key}: ${f.value}`).join("\n"))
    if (recall.decisions.length) parts.push("Past decisions:\n" + recall.decisions.map((d) => `- ${d.summary}${d.rationale ? ` (${d.rationale})` : ""}`).join("\n"))
    if (recall.turns.length) parts.push("Relevant earlier conversation:\n" + recall.turns.map((t) => `[${t.role}] ${t.content}`).join("\n"))
    return parts.join("\n\n")
  }

  /** Post-turn consolidation: batches un-consolidated turns to the reasoner and extracts durable memory. */
  async consolidate(sessionId: string, batchSize = 10): Promise<void> {
    const rows = this.db
      .prepare(
        `SELECT id, role, content FROM chat_turns
         WHERE session_id = ? AND consolidated = 0
         ORDER BY id ASC LIMIT ?`
      )
      .all(sessionId, batchSize) as { id: number; role: string; content: string }[]

    if (rows.length === 0) return

    const transcript = rows.map((r) => `[${r.role}] ${r.content}`).join("\n")

    let raw: string
    try {
      raw = await this.reasoner(CONSOLIDATION_PROMPT, transcript)
    } catch (err) {
      console.error("[memory] consolidate: reasoner call failed", err)
      return
    }

    let parsed: { facts?: Fact[]; prefs?: Fact[]; decisions?: Decision[] }
    try {
      const jsonMatch = raw.match(/\{[\s\S]*\}/)
      parsed = JSON.parse(jsonMatch ? jsonMatch[0] : raw)
    } catch {
      console.error("[memory] consolidate: reasoner returned non-JSON, skipping", raw)
      return
    }

    const now = Date.now()
    const upsertFact = this.db.prepare(
      `INSERT INTO project_facts (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    )
    const upsertPref = this.db.prepare(
      `INSERT INTO user_prefs (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    )
    const insertDecision = this.db.prepare(`INSERT INTO decisions (summary, rationale, created_at) VALUES (?, ?, ?)`)
    const markConsolidated = this.db.prepare(`UPDATE chat_turns SET consolidated = 1 WHERE id = ?`)

    const tx = this.db.transaction(() => {
      for (const f of parsed.facts ?? []) upsertFact.run(f.key, f.value, now)
      for (const p of parsed.prefs ?? []) upsertPref.run(p.key, p.value, now)
      for (const d of parsed.decisions ?? []) insertDecision.run(d.summary, d.rationale ?? null, now)
      for (const r of rows) markConsolidated.run(r.id)
    })
    tx()
  }

  getFacts(): Fact[] {
    return this.db.prepare(`SELECT key, value FROM project_facts ORDER BY updated_at DESC`).all() as Fact[]
  }

  getPrefs(): Fact[] {
    return this.db.prepare(`SELECT key, value FROM user_prefs ORDER BY updated_at DESC`).all() as Fact[]
  }

  getDecisions(): Decision[] {
    return this.db.prepare(`SELECT summary, rationale FROM decisions ORDER BY created_at DESC LIMIT 50`).all() as Decision[]
  }
}
