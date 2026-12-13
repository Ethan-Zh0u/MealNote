import assert from 'node:assert/strict';
import test from 'node:test';
import { createMealAI } from '../server/deepseek.js';
import { intake } from '../shared/nutrition.js';
import { askCases, caseContext, caseProposals, expectedProposal, scenarioSource } from './fixtures/ask-ai-cases.js';

const examples = {
  F01: [{ name: '米饭', served: 150 }, { name: '水煮蛋', served: 100 }],
  F02: [{ name: '米饭', kind: 'food', served: 150 }, { name: '冰美式', kind: 'drink', served: 400, servingFraction: 0.5 }],
  M05: [{ name: '豆腐', served: null }],
  B06: [{ name: '瑞幸大杯美式', served: 400, nutrition: { caffeine: 120 }, sourceMatch: 'exact', sourceIds: ['web-source-1'] }],
};

function simulatedUpstream(testCase, requests) {
  let reviews = 0;
  return async (url, request) => {
    const path = new URL(url).pathname;
    const body = JSON.parse(request.body);
    if (path === '/v1/tools/search') {
      requests.push({ stage: 'search', body });
      if (testCase.fault === 'unavailable') return Response.json({}, { status: 503 });
      return Response.json({ results: testCase.fault === 'empty' ? [] : [scenarioSource(testCase.classification)] });
    }
    assert.equal(path, '/chat/completions');
    const system = body.messages[0].content;
    const input = JSON.parse(body.messages[1].content[0].text);
    let stage;
    let output;
    if (system.startsWith('Classify')) {
      stage = 'classify';
      output = testCase.classification;
    } else if (system.startsWith('Check the draft')) {
      stage = 'review';
      reviews++;
      output = testCase.fault === 'rejected' ? { accept: false }
        : testCase.fault === 'off-topic' && reviews === 1 ? { accept: false, issue: 'relevance' }
          : { accept: true };
    } else if (system.startsWith('Identify each separate serving')) {
      stage = 'estimate';
      output = { items: examples[testCase.id] };
      assert.ok(output.items, 'A record proposal needs a test estimate');
    } else {
      assert.ok(system.startsWith('Answer the latest question'));
      stage = 'answer';
      const sourceIds = input.facts.filter(fact => fact.id.startsWith('web-source-')).map(fact => fact.id);
      const answer = testCase.fault === 'off-topic'
        ? input.revision ? '米饭还剩 50 g。' : '你今天已经记录了 400 kcal。'
        : '模拟模型回答';
      output = { answer, ids: sourceIds };
    }
    requests.push({ stage, input, thinking: body.thinking?.type });
    return Response.json({ choices: [{ message: { content: JSON.stringify(output) }, finish_reason: 'stop' }] });
  };
}

const proposalAmounts = { F05: 100, M02: 60, M05: 150, B06: 400, B07: 200, B11: 200, W01: 300, W04: 300, S03: 1, S05: 1, S07: 2 };

test('the evaluation resolves every operation and does not report an invalid multi-step reply as a partial success',async()=>{
  const context=caseContext(askCases.find(entry=>entry.id==='D01'));
  const water=ml=>({action:{type:'water',ml}});
  const pair={operations:[water(200),water(300)]};
  const steps=await caseProposals(pair,context);
  assert.deepEqual(steps.map(step=>step.items[0].consumed),[200,300]);
  const [combined]=await caseProposals({...pair,combine:true},context);
  assert.deepEqual(combined.items.map(item=>item.consumed),[200,300]);
  assert.deepEqual(await caseProposals({operations:[water(200),{change:{id:'missing',kind:'amount',value:300}}]},context),[]);
});

for (const testCase of askCases) {
  test(`Ask AI ${testCase.id} ${testCase.question}`, async () => {
    const requests = [];
    const ai = createMealAI({ key: 'fixture-only', fetcher: simulatedUpstream(testCase, requests) });
    const context = caseContext(testCase);
    const { ask } = context;
    const reply = await ai.ask({ ...ask, spend() {} });
    const [preview, ...extra] = await caseProposals(reply, context, (kind, note) =>
      ai.estimate({ kind, note, source:'text', lang:ask.lang }));
    assert.equal(extra.length,0,'unexpected extra operation');
    const { route, product, think } = testCase.classification;
    const proposalType = expectedProposal(testCase);
    assert.equal(preview?.type, proposalType);
    if (Object.hasOwn(proposalAmounts, testCase.id)) {
      assert.equal(preview.items[0].consumed, proposalAmounts[testCase.id]);
    }
    const expectedSearch = route === 'product' || route === 'research' || Boolean(product && route === 'preset');
    const expectedThinking = route === 'plan' || route === 'research' || think === true;
    const search = requests.filter(request => request.stage === 'search');
    assert.equal(search.length, expectedSearch ? testCase.fault === 'unavailable' ? 2 : 1 : 0);
    for (const request of search) assert.deepEqual(Object.keys(request.body).sort(), ['count', 'query']);
    assert.equal(requests.some(request => request.thinking === 'enabled'), expectedThinking);
    assert.ok(requests.filter(request => ['classify', 'review', 'estimate'].includes(request.stage))
      .every(request => request.thinking === 'disabled'));
    if (!proposalType) assert.equal(typeof reply.answer, 'string');
    if (expectedSearch && !testCase.fault) {
      assert.ok((reply.sources ?? preview?.items[0].sources)?.length);
    }
    if (testCase.id === 'F02') assert.equal(preview.items[1].consumed, 200);
    if (testCase.id === 'F03') assert.deepEqual(requests.find(request => request.stage === 'answer').input.facts, []);
    if (testCase.id === 'B03') assert.match(reply.answer, /品牌和产品名/);
    if (testCase.id === 'W02') assert.match(reply.answer, /实际喝了多少毫升/);
    if (testCase.id === 'M05') {
      assert.match(requests.find(request => request.stage === 'estimate').input.note, /整份是 200 g/);
    }
    if (testCase.id === 'M06') assert.match(reply.answer, /哪一项/);
    if (testCase.id === 'K02') assert.ok(requests.some(request => request.stage === 'answer'));
    if (testCase.id === 'B09' || testCase.id === 'B10') {
      const pending = requests[0].input.items[0].text;
      assert.match(pending, /consumed not confirmed/);
      assert.match(pending, /Whole-serving nutrients: .*caffeine 120 mg/);
      assert.doesNotMatch(pending, /consumed 400/);
    }
    if (testCase.id === 'S02') assert.equal(reply.needsSupplementDetails, true);
    if (testCase.id === 'S03') assert.equal(intake(preview.items[0]).protein, 24);
    if (testCase.id === 'X02') assert.match(reply.answer, /联网查询暂时不可用/);
    if (testCase.id === 'X03') assert.match(reply.answer, /暂时无法核实/);
    if (testCase.id === 'X07') {
      assert.deepEqual(requests.map(request => request.stage), ['classify', 'answer', 'review', 'answer', 'review']);
      assert.equal(requests[3].input.question, ask.question);
      assert.deepEqual(requests[3].input.facts, requests[1].input.facts);
      assert.equal(reply.answer, '米饭还剩 50 g。');
    }
    if (testCase.id === 'X08') {
      assert.match(reply.answer, /没能给出可以核对的回答/);
      assert.equal(reply.sources, undefined);
    }
  });
}
