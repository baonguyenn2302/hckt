/**
 * Comprehensive Test Suite for HCKT Quiz Generator System
 * Runs in both Node.js (`node tests/test_quiz_generator.js`) and JavaScriptCore (`jsc tests/test_quiz_generator.js`)
 */

if (typeof load === 'undefined' && typeof require === 'function') {
  const path = require('path');
  globalThis.print = console.log;
  globalThis.load = function (filePath) {
    return require(path.resolve(process.cwd(), filePath));
  };
}

load('js/topic_data.js');
const QuestionParser = load('js/parser.js') || globalThis.QuestionParser;
const QuizGenerator = load('js/quiz_generator.js') || globalThis.QuizGenerator;
const ScoringEngine = load('js/scoring.js') || globalThis.ScoringEngine;

let passCount = 0;
let failCount = 0;

function assert(condition, message) {
  if (condition) {
    print('  [PASS] ' + message);
    passCount++;
  } else {
    print('  [FAIL] ' + message);
    failCount++;
  }
}

function assertEquals(actual, expected, message) {
  if (actual === expected) {
    print('  [PASS] ' + message + ' (Value: ' + actual + ')');
    passCount++;
  } else {
    print('  [FAIL] ' + message + ' (Expected: ' + expected + ', Got: ' + actual + ')');
    failCount++;
  }
}

print('========================================================');
print('🧪 RUNNING HCKT QUIZ GENERATOR TEST SUITE');
print('========================================================\n');

// TEST 1: PARSING AND NORMALIZING QUESTION BANKS
print('--- TEST 1: Question Bank Parsing & Normalization ---');
const rawTopics = (typeof window !== 'undefined' ? window : globalThis).RAW_TOPIC_DATA;
assert(!!rawTopics.chtm && !!rawTopics.hc, 'Both topics (chtm, hc) are present in RAW_TOPIC_DATA');

const parsedCHTM = QuestionParser.parseTopicMarkdown(rawTopics.chtm.rawMarkdown, 'chtm', rawTopics.chtm.title);
const parsedHC = QuestionParser.parseTopicMarkdown(rawTopics.hc.rawMarkdown, 'hc', rawTopics.hc.title);

assertEquals(parsedCHTM.totalParsed, 44, 'CHTM total parsed questions count');
assertEquals(parsedCHTM.validCount, 42, 'CHTM valid questions count');
assertEquals(parsedCHTM.invalidCount, 2, 'CHTM invalid questions caught (missing * in Q12 and Q16)');
assertEquals(parsedCHTM.duplicateCount, 0, 'CHTM duplicate count');

assertEquals(parsedHC.totalParsed, 31, 'HC total parsed questions count');
assertEquals(parsedHC.validCount, 31, 'HC valid questions count (including inline *A in Q17)');
assertEquals(parsedHC.invalidCount, 0, 'HC invalid questions count');
assertEquals(parsedHC.duplicateCount, 0, 'HC duplicate count');

// Verify HTML entity decoding and [!b:$...$] stripping
const entityQ = parsedCHTM.validQuestions.find(q => q.origNumber === 4 && q.cleanText.includes('quân trang'));
assert(!!entityQ && entityQ.cleanText.includes('"') && !entityQ.cleanText.includes('&quot;') && !entityQ.cleanText.includes('[!b:'), 'HTML entities decoded and [!b:$...$] tags stripped');

// Verify Câu N: format and duplicate/invalid filtering
const syntheticMd = [
  '[!b:$I. Câu hỏi dễ$]',
  'Câu 1: Câu hỏi hợp lệ đầu tiên?',
  '*A. Đáp án đúng',
  'B. Đáp án sai 1',
  'C. Đáp án sai 2',
  'D. Đáp án sai 3',
  'Câu 2: Câu hỏi hợp lệ đầu tiên?',
  '*A. Đáp án đúng',
  'B. Đáp án sai 1',
  'Câu 3: Câu hỏi thiếu đáp án đúng?',
  'A. Phương án 1',
  'B. Phương án 2',
  'Câu 4: Câu hỏi nhiều đáp án đúng?',
  '*A. Đúng 1',
  '*B. Đúng 2',
].join('\n');
const parsedSynth = QuestionParser.parseTopicMarkdown(syntheticMd, 'synth', 'Synthetic');
assertEquals(parsedSynth.validCount, 1, 'Synthetic topic keeps 1 unique valid question');
assertEquals(parsedSynth.duplicateCount, 1, 'Synthetic topic filters 1 duplicate question');
assertEquals(parsedSynth.invalidCount, 2, 'Synthetic topic catches 2 invalid questions');

// Verify stable IDs
const sampleQ = parsedCHTM.validQuestions[0];
assert(sampleQ.id.startsWith('chtm_q'), 'Question has stable ID format');
assert(sampleQ.options.every(o => o.id.startsWith(sampleQ.id + '_opt')), 'Options have stable IDs');
assert(!!sampleQ.correctOptionId, 'Question has valid correctOptionId');

// TEST 2: VALIDATION OF MINIMUM QUESTIONS REQUIREMENT
print('\n--- TEST 2: Validation of Minimum Questions Requirement ---');
const dummyBanks = [
  { topicId: 'chtm', topicTitle: 'CHTM', validQuestions: Array(14).fill({ id: '1' }) },
  { topicId: 'hc', topicTitle: 'HC', validQuestions: Array(20).fill({ id: '2' }) },
];
const valErrors = QuizGenerator.validateTopicBanks(dummyBanks);
assert(valErrors.length > 0, 'Validation fails when a topic has < 15 questions for combined 30Q test');
assert(valErrors[0].includes('còn thiếu 1 câu'), 'Validation error clearly specifies missing count');

// TEST 3: BALANCED COMBINED QUIZ GENERATION (15 CHTM + 15 HC = 30)
print('\n--- TEST 3: Quiz Generation Balanced 15-15 & Exactly 30 Questions ---');
const topicBanks = [parsedCHTM, parsedHC];
const generated = QuizGenerator.generateQuizzes(topicBanks, { numTests: 7, mode: 'combined' });

assertEquals(generated.tests.length, 7, 'Generates requested number of tests (7 tests)');

let all30 = true;
let allBalanced = true;
let allNoDupInTest = true;
let allInterleaved = true;

generated.tests.forEach(test => {
  if (test.questions.length !== 30) all30 = false;

  const dist = test.topic_distribution;
  if (dist.chtm !== 15 || dist.hc !== 15) {
    allBalanced = false;
  }

  const ids = new Set();
  test.questions.forEach(q => {
    if (ids.has(q.id)) allNoDupInTest = false;
    ids.add(q.id);
  });

  let maxConsecutive = 1;
  let currConsecutive = 1;
  for (let i = 1; i < test.questions.length; i++) {
    if (test.questions[i].topic_id === test.questions[i - 1].topic_id) {
      currConsecutive++;
      if (currConsecutive > maxConsecutive) maxConsecutive = currConsecutive;
    } else {
      currConsecutive = 1;
    }
  }
  if (maxConsecutive >= 15) allInterleaved = false;
});

assert(all30, 'Every combined test has exactly 30 questions');
assert(allBalanced, 'Every combined test has balanced 15-15 questions (15 CHTM, 15 HC)');
assert(allNoDupInTest, 'No duplicate questions within any test');
assert(allInterleaved, 'Questions are interleaved across topics using Fisher-Yates shuffle');

// TEST 4: OPTION SHUFFLING & CORRECT ANSWER PRESERVATION
print('\n--- TEST 4: Option Shuffling and Correct Answer Preservation ---');
let allCorrectPreserved = true;
let allLettersValid = true;

generated.tests.forEach(test => {
  test.questions.forEach(q => {
    const correctChoice = q.choices.find(c => c.id === q.correct_option_id);
    if (!correctChoice) {
      allCorrectPreserved = false;
    } else {
      if (correctChoice.letter !== q.correct_letter) allCorrectPreserved = false;
      if (correctChoice.text !== q.correct_text) allCorrectPreserved = false;
    }

    const letters = q.choices.map(c => c.letter).join('');
    if (q.choices.length === 4 && letters !== 'ABCD') {
      allLettersValid = false;
    }
  });
});

assert(allCorrectPreserved, 'Correct answer is strictly preserved via correct_option_id after option shuffle');
assert(allLettersValid, 'Options are re-indexed with standard letters A, B, C, D');

// TEST 5: UMBRELLA / POSITION-DEPENDENT OPTION HANDLING
print('\n--- TEST 5: Umbrella / Position-dependent Option Handling ---');
const hcQ27 = parsedHC.validQuestions.find(q => q.origNumber === 27);
assert(!!hcQ27, 'HC Q27 ("Cả ba phương án trên") is parsed');
const shuffledHcQ27 = QuizGenerator.shuffleQuestionOptions(hcQ27);
const umbrellaHcChoice = shuffledHcQ27.choices.find(c => c.id === hcQ27.correctOptionId);
assertEquals(umbrellaHcChoice.letter, 'D', 'HC Q27 umbrella option "Cả ba phương án trên" is kept at position D');
assertEquals(shuffledHcQ27.correctLetter, 'D', 'HC Q27 correctLetter updated to D based on stable option ID');

const synthUmbrellaQ = {
  id: 'synth_u1',
  topicId: 'chtm',
  topicTitle: 'Test',
  origNumber: 999,
  cleanText: 'Câu hỏi thử nghiệm lựa chọn vị trí',
  options: [
    { id: 'synth_opt1', text: 'Tất cả các đáp án', isCorrect: true, origLetter: 'A' },
    { id: 'synth_opt2', text: 'Lựa chọn thường 1', isCorrect: false, origLetter: 'B' },
    { id: 'synth_opt3', text: 'Lựa chọn thường 2', isCorrect: false, origLetter: 'C' },
    { id: 'synth_opt4', text: 'Lựa chọn thường 3', isCorrect: false, origLetter: 'D' },
  ],
  correctOptionId: 'synth_opt1',
  correctText: 'Tất cả các đáp án',
  lineNumber: 1,
};
const shuffledSynthU = QuizGenerator.shuffleQuestionOptions(synthUmbrellaQ);
assertEquals(shuffledSynthU.choices.find(c => c.id === 'synth_opt1').letter, 'D', 'Umbrella option "Tất cả các đáp án" is kept at D');

// TEST 6: SCORING ENGINE EVALUATION
print('\n--- TEST 6: Scoring Engine Evaluation ---');
const test1 = generated.tests[0];
const mockAnswers = {};
for (let i = 1; i <= 20; i++) {
  mockAnswers[i] = test1.questions[i - 1].correct_option_id;
}
for (let i = 21; i <= 25; i++) {
  const wrongChoice = test1.questions[i - 1].choices.find(c => c.id !== test1.questions[i - 1].correct_option_id);
  mockAnswers[i] = wrongChoice.id;
}

const scoreResult = ScoringEngine.evaluateTest(test1, mockAnswers);
assertEquals(scoreResult.correctCount, 20, 'Score correct count');
assertEquals(scoreResult.wrongCount, 5, 'Score wrong count');
assertEquals(scoreResult.unattemptedCount, 5, 'Score unattempted count');
assertEquals(scoreResult.score10, 6.7, 'Score on 10-point scale: 20/30 * 10 = 6.7');
assertEquals(scoreResult.percentage, 67, 'Percentage score: 67%');
assertEquals(scoreResult.grade, 'Khá', 'Grade evaluation for 6.7 is Khá');
assertEquals(scoreResult.topicBreakdown.length, 2, 'Topic breakdown has both topics');

// TEST 7: SINGLE TOPIC QUIZZES
print('\n--- TEST 7: Single Topic Quizzes ---');
for (const bank of topicBanks) {
  for (const count of [10, 20, 30]) {
    const data = QuizGenerator.generateQuizzes(topicBanks, {
      mode: 'topic',
      topicId: bank.topicId,
      questionCount: count,
      numTests: 3,
    });
    assert(
      data.tests.every(t => t.total_questions === count && t.questions.every(q => q.topic_id === bank.topicId)),
      `Only ${bank.topicId}, exactly ${count} questions per test`
    );
    assert(
      data.tests.every(t => new Set(t.questions.map(q => q.id)).size === count),
      `No repeated questions within ${bank.topicId} ${count}Q test`
    );
    const test = data.tests[0];
    const answers = {};
    test.questions.forEach(q => { answers[q.q_num] = q.correct_option_id; });
    assertEquals(ScoringEngine.evaluateTest(test, answers).score10, 10, `Topic ${bank.topicId} scoring preserves correct answers`);
  }
}

for (const options of [
  { topicId: 'chtm', questionCount: 9 },
  { topicId: 'chtm', questionCount: 31 },
  { topicId: 'chtm', questionCount: 10.5 },
  { topicId: 'missing', questionCount: 20 },
]) {
  let rejected = false;
  try {
    QuizGenerator.generateQuizzes(topicBanks, { ...options, mode: 'topic', numTests: 1 });
  } catch (err) {
    rejected = true;
  }
  assert(rejected, 'Reject invalid topic/count: ' + JSON.stringify(options));
}

print('\n========================================================');
print('📊 TEST SUMMARY: ' + passCount + ' PASSED, ' + failCount + ' FAILED');
print('========================================================');
if (failCount > 0) {
  throw new Error('Test suite failed with ' + failCount + ' failures.');
}
