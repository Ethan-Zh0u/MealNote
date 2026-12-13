import { createMealAI } from '../server/deepseek.js';
import { intake } from '../shared/nutrition.js';
import { askCases, caseContext, caseProposals, expectedProposal } from '../tests/fixtures/ask-ai-cases.js';

const key = process.env.DEEPSEEK_API_KEY?.trim();
const model = process.env.DEEPSEEK_MODEL?.trim() || 'deepseek-flash';
const selected = new Set(process.argv.slice(2).map(id => id.toUpperCase()));
const missing = [...selected].filter(id => !askCases.some(testCase => testCase.id === id && !testCase.fault));
const requiredAmounts = {
  D01: [/33\.(?:75|8)\s*(?:g|克)/i],
  M01: [/50\s*(?:g|克)/i],
  M03: [/65\s*(?:kcal|大卡|千卡)/i],
  B01: [/60\s*(?:mg|毫克)/i],
  B02: [/30\s*(?:mg|毫克)/i, /100\s*(?:mL|毫升)/i],
  B08: [/60\s*mg/i],
  B10: [/120\s*(?:mg|毫克)/i],
  W03: [/700\s*(?:mL|毫升)/i, /1[ ,，]?100\s*(?:mL|毫升)/i],
  X06: [/30\s*(?:g|克)/i],
};

if (!key) {
  process.stderr.write('MealNote DeepSeek key is missing. Load web/.env or set DEEPSEEK_API_KEY in the environment.\n');
  process.exitCode = 2;
} else if (missing.length) {
  process.stderr.write(`Unavailable for live evaluation (unknown or simulated fault): ${missing.join(', ')}\n`);
  process.exitCode = 2;
} else {
  const cases = askCases.filter(testCase => !testCase.fault && (!selected.size || selected.has(testCase.id)));
  for (const testCase of cases) {
    const started = Date.now();
    const requests = [];
    const ai = createMealAI({ key, model, fetcher: (url, request) => {
      const path = new URL(url).pathname;
      const body = JSON.parse(request.body);
      const system = body.messages?.[0]?.content;
      const stage = path === '/v1/tools/search' ? 'search' : system.split(/[.!?]/, 1)[0];
      requests.push({ stage, thinking: body.thinking?.type ?? 'off' });
      return fetch(url, request);
    } });
    const context = caseContext(testCase);
    const { ask } = context;
    const output = { id: testCase.id, model, question: ask.question, history: ask.history, expected: testCase.expect };
    const spend = () => {
      if (requests.length >= 8) throw new Error('Evaluation request limit reached');
    };
    try {
      const reply = await ai.ask({ ...ask, spend });
      const drafts = await caseProposals(reply, context, (kind, note) =>
        ai.estimate({ kind, note, source:'text', lang:ask.lang, spend }));
      output.answer = reply.answer ?? null;
      output.sources = reply.sources ?? [];
      output.reviewFlags = [];
      output.proposals = drafts.map(draft => ({
        type:draft.type,
        items:draft.items.map(item => ({
          name:item.name, served:item.served, consumed:item.consumed, fraction:item.servingFraction,
          nutrients:intake(item), sources:item.sources ?? [], tier:item.estimateTier,
        })),
      }));
      if (drafts.length) {
        output.proposal = output.proposals[0];
        if (drafts.length > 1) output.reviewFlags.push('Check all proposed actions before accepting this case');
      } else if (reply.change || reply.action || reply.labelUpdate || reply.removeItem || reply.deleteEntry || reply.operations?.length) {
        output.error = 'The proposed action did not resolve against this case.';
        process.exitCode = 1;
      }
      if (expectedProposal(testCase) !== output.proposal?.type) output.reviewFlags.push('Unexpected answer or record proposal');
      for (const amount of requiredAmounts[testCase.id] ?? []) {
        if (!amount.test(output.answer ?? '')) output.reviewFlags.push(`Check requested number and unit against ${amount}`);
      }
      const expectsSearch = ['product', 'research'].includes(testCase.classification.route) ||
        Boolean(testCase.classification.product && testCase.classification.route === 'preset');
      if (expectsSearch !== requests.some(request => request.stage === 'search')) output.reviewFlags.push('Check whether this case should use web search');
      if (expectsSearch && !output.sources.length && !output.proposals.some(step => step.items.some(item => item.sources.length))) {
        output.reviewFlags.push('Check whether the answer explains missing or unverified sources');
      }
    } catch (error) {
      output.error = error.upstreamStatus ? `DeepSeek HTTP ${error.upstreamStatus}` : error.message;
      process.exitCode = 1;
      if ([401, 402, 403].includes(error.upstreamStatus)) {
        process.stdout.write(JSON.stringify({ ...output, requests, durationMs: Date.now() - started }) + '\n');
        break;
      }
    }
    process.stdout.write(JSON.stringify({ ...output, requests, durationMs: Date.now() - started }) + '\n');
  }
}
