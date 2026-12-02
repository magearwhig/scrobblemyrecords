import { DetectedIssue } from '../../../../src/backend/services/dataQuality/detectors';
import {
  buildJudgePrompt,
  createOllamaJudge,
  parseJudgeReply,
} from '../../../../src/backend/services/dataQuality/judge';

const issue: DetectedIssue = {
  id: 'i1',
  kind: 'artist-near',
  group: 'artists',
  confidence: 'possible',
  candidates: [
    {
      id: 'the format',
      name: 'The Format',
      rawName: 'the format',
      plays: 12,
      spellings: [{ name: 'The Format', plays: 12 }],
      canKeep: true,
      sources: [],
      sample: ['Dog Problems', 'Interventions + Lullabies'],
    },
    {
      id: 'teh format',
      name: 'Teh Format',
      rawName: 'teh format',
      plays: 1,
      spellings: [{ name: 'Teh Format', plays: 1 }],
      canKeep: false,
      sources: [],
      sample: ['Dog Problems'],
    },
  ],
  targetId: 'the format',
  evidence: ['Names one letter apart', 'Both have plays of "Dog Problems"'],
  plays: 13,
};

describe('buildJudgePrompt', () => {
  it('lists the names with plays, a labelled listening sample, and numbered evidence', () => {
    const { user, system } = buildJudgePrompt(issue);

    expect(system).toMatch(/JSON/);
    expect(system).toMatch(/"verdict"/);
    expect(user).toContain('C1: "The Format" (artist, 12 plays)');
    expect(user).toContain('C2: "Teh Format" (artist, 1 play)');
    expect(user).toContain(
      'Albums played (a sample of listening, not a full discography): "Dog Problems", "Interventions + Lullabies"'
    );
    expect(user).toContain('E1: Names one letter apart');
    expect(user).toContain('E2: Both have plays of "Dog Problems"');
  });

  it('is the same text for the same issue (so a verdict can be cached by it)', () => {
    expect(buildJudgePrompt(issue)).toEqual(buildJudgePrompt(issue));
  });
});

describe('parseJudgeReply', () => {
  it('reads a verdict, the name to keep and the evidence it used', () => {
    expect(
      parseJudgeReply(
        JSON.stringify({
          verdict: 'same',
          keep: 'C1',
          reason: '"Teh" is a typo of "The".',
          evidence: ['E1', 'E2', 'E9'],
        }),
        issue
      )
    ).toEqual({
      verdict: 'same',
      keep: 'the format',
      reason: '"Teh" is a typo of "The".',
      evidence: ['Names one letter apart', 'Both have plays of "Dog Problems"'],
    });
  });

  it('drops a name to keep that cannot be kept, or with a verdict other than same', () => {
    expect(
      parseJudgeReply(
        '{"verdict":"same","keep":"C2","reason":"r","evidence":[]}',
        issue
      )?.keep
    ).toBeUndefined();
    expect(
      parseJudgeReply(
        '{"verdict":"different","keep":"C1","reason":"r","evidence":[]}',
        issue
      )?.keep
    ).toBeUndefined();
  });

  it('a malformed reply is null, not "unsure" (so it is asked again)', () => {
    expect(parseJudgeReply('not json', issue)).toBeNull();
    expect(
      parseJudgeReply('{"verdict":"maybe","reason":"r"}', issue)
    ).toBeNull();
    expect(parseJudgeReply('{"verdict":"same"}', issue)).toBeNull();
    expect(
      parseJudgeReply('{"verdict":"unsure","reason":"Hard to say"}', issue)
    ).toEqual({ verdict: 'unsure', reason: 'Hard to say', evidence: [] });
  });

  it('shortens a long reason', () => {
    const reply = parseJudgeReply(
      JSON.stringify({ verdict: 'unsure', reason: 'x'.repeat(500) }),
      issue
    );
    expect(reply?.reason.length).toBeLessThanOrEqual(240);
  });
});

describe('createOllamaJudge', () => {
  const settings = (over = {}) => ({
    readJSON: jest.fn().mockResolvedValue({
      enabled: true,
      baseUrl: 'http://localhost:11434',
      model: 'qwen3.5:9b',
      timeout: 60000,
      ...over,
    }),
  });
  const fetchMock = jest.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  it('uses the model in Settings → AI, with its digest', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        models: [
          { name: 'mistral:latest', digest: 'm' },
          { name: 'qwen3.5:9b', digest: 'q123' },
        ],
      }),
    });
    expect(await createOllamaJudge(settings()).model()).toEqual({
      name: 'qwen3.5:9b',
      digest: 'q123',
    });
  });

  it('has no model when AI is off, the model is missing, or Ollama is down', async () => {
    expect(
      await createOllamaJudge(settings({ enabled: false })).model()
    ).toBeNull();
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ models: [] }),
    });
    expect(await createOllamaJudge(settings()).model()).toBeNull();
    fetchMock.mockRejectedValue(new Error('ECONNREFUSED'));
    expect(await createOllamaJudge(settings()).model()).toBeNull();
  });

  it('asks for JSON at temperature 0', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ message: { content: '{"verdict":"unsure"}' } }),
    });
    const reply = await createOllamaJudge(settings()).ask(
      [{ role: 'user', content: 'hi' }],
      'mistral:latest'
    );
    expect(reply).toBe('{"verdict":"unsure"}');
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body).toEqual(
      expect.objectContaining({
        // The model the run started with, even if Settings → AI changed
        model: 'mistral:latest',
        format: 'json',
        think: false,
        options: expect.objectContaining({ temperature: 0 }),
      })
    );
  });
});
