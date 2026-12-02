import type { FileStorage } from '../../utils/fileStorage';
import { createLogger } from '../../utils/logger';
import {
  type ChatMessage,
  DEFAULT_OLLAMA_SETTINGS,
  OllamaService,
  type OllamaSettings,
} from '../ollamaService';

import { DetectedIssue } from './detectors';

const logger = createLogger('DataQualityJudge');

/** The model the judge asks, and how it asks */
export interface DataQualityJudge {
  /** The model in Settings → AI with its digest; null when Ollama is off or down */
  model(): Promise<{ name: string; digest: string } | null>;
  /** Ask `model` (the one a run started with) */
  ask(messages: ChatMessage[], model: string): Promise<string>;
}

const AI_SETTINGS_FILE = 'settings/ai-settings.json';

/**
 * The Ollama judge for possible (near) matches: it gives an opinion, never
 * applies anything. Bump PROMPT_VERSION when the prompt changes, so cached
 * verdicts for the old one are asked again. See .plan/done/data-quality-plan.md
 * (principle 6).
 */
export const PROMPT_VERSION = 1;

export type JudgeVerdict = 'same' | 'different' | 'unsure';

export interface JudgeReply {
  verdict: JudgeVerdict;
  /** The candidate id to keep, when the verdict is same and it can be kept */
  keep?: string;
  reason: string;
  /** The evidence lines it said it used */
  evidence: string[];
}

const NOUN: Record<DetectedIssue['group'], string> = {
  artists: 'artist',
  albums: 'album',
  tracks: 'track',
  ownership: 'album',
  mappings: 'mapping',
};

const SAMPLE_LABEL: Record<DetectedIssue['group'], string> = {
  artists: 'Albums played',
  albums: 'Tracks played',
  tracks: 'Played',
  ownership: 'Tracks played',
  mappings: 'Played',
};

const SYSTEM = `You check a music listening history for names that were scrobbled two ways but are the same artist, album or track (typos, spelling, punctuation).
Two names are "same" only when they are the same thing written differently. Different recordings (live, demo, remix), different releases, different songs, and different people are "different". If the evidence isn't enough, say "unsure".
Reply with JSON only: {"verdict": "same" | "different" | "unsure", "keep": "C1" (the candidate whose name is right, only when same), "reason": "one short sentence", "evidence": ["E1", ...] (the evidence lines you relied on)}`;

const plays = (n: number) => `${n} play${n === 1 ? '' : 's'}`;

/** The chat for one issue; the same issue always gives the same text */
export function buildJudgePrompt(issue: DetectedIssue): {
  system: string;
  user: string;
} {
  const noun = NOUN[issue.group];
  const lines: string[] = [];
  if (issue.artist) lines.push(`By: "${issue.artist}"`);
  if (issue.album) lines.push(`On the album: "${issue.album}"`);
  lines.push('', 'Candidates:');
  issue.candidates.forEach((c, i) => {
    lines.push(`C${i + 1}: "${c.name}" (${noun}, ${plays(c.plays)})`);
    const others = c.spellings.filter(s => s.name !== c.name);
    if (others.length > 0) {
      lines.push(
        `  Also scrobbled as: ${others.map(s => `"${s.name}"`).join(', ')}`
      );
    }
    if (c.sample?.length) {
      lines.push(
        `  ${SAMPLE_LABEL[issue.group]} (a sample of listening, not a full discography): ${c.sample
          .map(s => `"${s}"`)
          .join(', ')}`
      );
    }
  });
  lines.push('', 'Evidence:');
  issue.evidence.forEach((line, i) => lines.push(`E${i + 1}: ${line}`));
  lines.push('', `Are these the same ${noun}?`);
  return { system: SYSTEM, user: lines.join('\n') };
}

export function judgeMessages(issue: DetectedIssue): ChatMessage[] {
  const { system, user } = buildJudgePrompt(issue);
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

const VERDICTS = new Set<JudgeVerdict>(['same', 'different', 'unsure']);
const MAX_REASON = 240;

/**
 * The model's reply, checked: null when it isn't the JSON asked for (so it
 * is asked again rather than cached as "unsure"). A name to keep must be a
 * candidate that can be kept, and only goes with "same"; evidence is
 * limited to the issue's own lines.
 */
export function parseJudgeReply(
  text: string,
  issue: DetectedIssue
): JudgeReply | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object') return null;
  const reply = data as Record<string, unknown>;
  const verdict = reply.verdict as JudgeVerdict;
  if (!VERDICTS.has(verdict)) return null;
  if (typeof reply.reason !== 'string' || !reply.reason.trim()) return null;

  const reason = reply.reason.trim();
  const candidate = (label: unknown) => {
    const match = typeof label === 'string' && label.match(/^C(\d+)$/i);
    return match ? issue.candidates[Number(match[1]) - 1] : undefined;
  };
  const keep = verdict === 'same' ? candidate(reply.keep) : undefined;
  const evidence = Array.isArray(reply.evidence)
    ? reply.evidence.flatMap(id => {
        const match = typeof id === 'string' && id.match(/^E(\d+)$/i);
        const line = match ? issue.evidence[Number(match[1]) - 1] : undefined;
        return line ? [line] : [];
      })
    : [];
  return {
    verdict,
    ...(keep?.canKeep && { keep: keep.id }),
    reason:
      reason.length > MAX_REASON
        ? `${reason.slice(0, MAX_REASON - 1)}…`
        : reason,
    evidence: Array.from(new Set(evidence)),
  };
}

/**
 * The judge on the local Ollama, with the model chosen in Settings → AI
 * (read on each use, so a change there applies to the next question)
 */
export function createOllamaJudge(
  fileStorage: Pick<FileStorage, 'readJSON'>
): DataQualityJudge {
  const settings = async (): Promise<OllamaSettings> => ({
    ...DEFAULT_OLLAMA_SETTINGS,
    ...((await fileStorage.readJSON<Partial<OllamaSettings>>(
      AI_SETTINGS_FILE
    )) ?? {}),
  });
  return {
    async model() {
      const s = await settings();
      if (!s.enabled) return null;
      try {
        const response = await fetch(`${s.baseUrl}/api/tags`, {
          signal: AbortSignal.timeout(5000),
        });
        if (!response.ok) return null;
        const data = (await response.json()) as {
          models?: Array<{ name: string; digest?: string }>;
        };
        const found = (data.models ?? []).find(
          m => m.name === s.model || m.name === `${s.model}:latest`
        );
        return found ? { name: found.name, digest: found.digest ?? '' } : null;
      } catch (error) {
        logger.debug('Ollama is not answering', error);
        return null;
      }
    },
    async ask(messages, model) {
      const s = await settings();
      // The first question loads the model, which can take a while
      return new OllamaService({
        ...s,
        model,
        timeout: Math.max(s.timeout, 120_000),
      }).chat(messages, { jsonMode: true, temperature: 0, think: false });
    },
  };
}
