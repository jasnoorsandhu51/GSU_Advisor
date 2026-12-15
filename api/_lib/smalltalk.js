// Greetings, thanks and "who are you" get a short canned reply: no retrieval, no LLM call,
// and they don't count against the daily limit. Only whole messages match, so
// "hi, when is the drop deadline?" still goes through RAG.

const NAME = String.raw`(?:\s+(?:martin|there|again|everyone|all))?`;
const END = String.raw`[\s!.?,:)(\-]*`;

const RULES = [
  {
    re: new RegExp(String.raw`^(?:hi+|hey+|hello+|hiya|howdy|yo|sup|what'?s\s+up|good\s+(?:morning|afternoon|evening))${NAME}${END}$`, 'i'),
    reply: "Hi! I'm Martin. Ask me anything about Georgia State: courses, degree requirements, deadlines, financial aid or campus services.",
  },
  {
    re: new RegExp(String.raw`^(?:how\s+are\s+you(?:\s+doing)?|how'?s\s+it\s+going)${NAME}${END}$`, 'i'),
    reply: "Doing well, thanks for asking! What can I help you find at GSU?",
  },
  {
    re: new RegExp(String.raw`^(?:(?:thanks|thank\s+you)(?:\s+(?:so|very)\s+much|\s+a\s+lot)?|thx|ty|tysm|appreciate\s+it)${NAME}${END}$`, 'i'),
    reply: 'Anytime! Anything else you want to know about GSU?',
  },
  {
    re: new RegExp(String.raw`^(?:who\s+are\s+you|what\s+are\s+you|what\s+can\s+you\s+do|what\s+do\s+you\s+do|help|what\s+can\s+i\s+ask(?:\s+you)?)${END}$`, 'i'),
    reply:
      "I'm Martin, an unofficial assistant for Georgia State students. I answer from official GSU pages and link my sources. " +
      'Try asking about degree requirements, course prerequisites, registration, deadlines, financial aid or campus services.',
  },
  {
    re: new RegExp(String.raw`^(?:bye|goodbye|see\s+ya|see\s+you|later|cya|good\s+night)${NAME}${END}$`, 'i'),
    reply: 'Good luck this semester! Come back anytime.',
  },
  {
    re: new RegExp(String.raw`^(?:ok(?:ay)?|k|cool|nice|great|awesome|perfect|got\s+it|sounds\s+good)${END}$`, 'i'),
    reply: 'Glad that helps. Anything else?',
  },
];

export function smallTalk(text) {
  const t = text.trim();
  if (t.length > 40) return null;
  return RULES.find((r) => r.re.test(t))?.reply ?? null;
}
