/**
 * Random Quiz Generator
 * Module handles:
 * - Sampling balanced 15-15 combined quizzes (30 questions) or 10–30 questions from one topic
 * - Ensuring no duplicate questions within any test
 * - Minimizing question overlap across multiple tests via usageMap
 * - Shuffling questions order with Fisher-Yates to interleave topics
 * - Shuffling options with Fisher-Yates while preserving correct answers via stable option IDs
 * - Handling position-dependent choices (e.g. "Tất cả các đáp án", "Cả A và B", "Cả ba phương án trên")
 * - Fresh generation on page reload with fingerprint differentiation from previous session
 */

(function (global) {
  'use strict';

  const COMBINED_PER_TOPIC = 15;

  class QuizGenerator {
    /**
     * Unbiased Fisher-Yates shuffle
     * @param {Array} array
     * @returns {Array} New shuffled array
     */
    static shuffle(array) {
      const arr = array.slice();
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      return arr;
    }

    /**
     * Generate fingerprint for a set of questions
     */
    static getFingerprint(questions) {
      return questions
        .map(q => q.id)
        .sort()
        .join('|');
    }

    /**
     * Detect if an option is position-dependent or umbrella (e.g., "Tất cả các đáp án", "Cả ba phương án trên")
     */
    static isUmbrellaOption(text) {
      if (!text) return false;
      const lower = text.toLowerCase().trim();
      return (
        /^tất cả(?:\s+các)?\s+(?:đáp án|phương án|lựa chọn|câu trên|ý trên)/i.test(lower) ||
        /^cả\s+(?:\d+|hai|ba|bốn)\s+(?:phương án|đáp án|ý|câu)\s+trên/i.test(lower) ||
        /^không có\s+(?:đáp án|phương án|lựa chọn)/i.test(lower) ||
        /^cả\s+[a-d]\s+(?:và|,)\s+[a-d]/i.test(lower) ||
        lower === 'tất cả đều đúng' ||
        lower === 'tất cả đều sai'
      );
    }

    /**
     * Shuffle options while preserving correct answer via stable ID
     * and keeping position-dependent choices at the end
     */
    static shuffleQuestionOptions(question) {
      const origOptions = question.options.map(opt => ({ ...opt }));
      const letters = 'ABCD';

      const umbrellaOptions = [];
      const regularOptions = [];

      origOptions.forEach(opt => {
        if (this.isUmbrellaOption(opt.text)) {
          umbrellaOptions.push(opt);
        } else {
          regularOptions.push(opt);
        }
      });

      let finalOptions;
      if (umbrellaOptions.length > 0 && regularOptions.length > 0) {
        const shuffledRegular = this.shuffle(regularOptions);
        const shuffledUmbrella = this.shuffle(umbrellaOptions);
        finalOptions = [...shuffledRegular, ...shuffledUmbrella];
      } else {
        finalOptions = this.shuffle(origOptions);
      }

      const choices = finalOptions.map((opt, idx) => ({
        id: opt.id,
        letter: letters[idx] || String.fromCharCode(65 + idx),
        text: opt.text,
        isCorrect: opt.id === question.correctOptionId,
        origLetter: opt.origLetter,
      }));

      const correctChoice = choices.find(c => c.id === question.correctOptionId);

      return {
        choices,
        correctLetter: correctChoice ? correctChoice.letter : 'A',
        correctOptionId: question.correctOptionId,
        correctText: question.correctText,
      };
    }

    /**
     * Validate that all 2 topics have at least minPerTopic valid questions
     * @param {Array<Object>} topicBanks
     * @param {number} minPerTopic
     */
    static validateTopicBanks(topicBanks, minPerTopic = COMBINED_PER_TOPIC) {
      const errors = [];
      if (!Array.isArray(topicBanks) || topicBanks.length !== 2) {
        errors.push(`Ngân hàng cần đúng 2 chủ đề (hiện có: ${topicBanks ? topicBanks.length : 0})`);
      }

      (topicBanks || []).forEach(topic => {
        const count = topic.validQuestions ? topic.validQuestions.length : 0;
        if (count < minPerTopic) {
          errors.push(
            `Chủ đề "${topic.topicTitle || topic.title}" (${topic.topicId}) chỉ có ${count} câu hợp lệ, còn thiếu ${minPerTopic - count} câu để đạt tối thiểu ${minPerTopic} câu/đề.`
          );
        }
      });

      return errors;
    }

    /**
     * Select the requested number of questions per topic, minimizing repetition across tests
     */
    static sampleBalancedQuestions(topicBanks, numTests, perTopic = COMBINED_PER_TOPIC) {
      const usageMap = new Map();
      topicBanks.forEach(tb => {
        tb.validQuestions.forEach(q => usageMap.set(q.id, 0));
      });

      const testsQuestions = [];

      for (let testIdx = 0; testIdx < numTests; testIdx++) {
        const testSelected = [];

        topicBanks.forEach(topic => {
          const validQs = topic.validQuestions.slice();
          const shuffledWithRandomTie = this.shuffle(validQs);
          shuffledWithRandomTie.sort((a, b) => {
            const usageA = usageMap.get(a.id) || 0;
            const usageB = usageMap.get(b.id) || 0;
            return usageA - usageB;
          });

          const picked = shuffledWithRandomTie.slice(0, perTopic);

          picked.forEach(q => {
            testSelected.push(q);
            usageMap.set(q.id, (usageMap.get(q.id) || 0) + 1);
          });
        });

        if (testSelected.length !== topicBanks.length * perTopic) {
          throw new Error(
            `Đề số ${testIdx + 1} không đủ ${topicBanks.length * perTopic} câu (chỉ có ${testSelected.length} câu)`
          );
        }

        const interleaved = this.shuffle(testSelected);
        testsQuestions.push(interleaved);
      }

      return testsQuestions;
    }

    /**
     * Generate complete quiz data for numTests (default 7)
     * @param {Array<Object>} topicBanks - Array of 2 parsed topic bank objects
     * @param {Object} options - { numTests, mode, topicId, questionCount, avoidPreviousFingerprint }
     * @returns {Object} { tests: Array, generatedAt: string, config: Object, topicSummary: Array }
     */
    static generateQuizzes(topicBanks, options = {}) {
      const numTests = options.numTests || 7;
      const avoidFingerprint = options.avoidPreviousFingerprint !== false;

      const mode = options.mode || 'combined';
      let selectedBanks = topicBanks;
      let perTopic = COMBINED_PER_TOPIC;

      if (mode === 'topic') {
        perTopic = options.questionCount === undefined ? 20 : options.questionCount;
        if (!Number.isInteger(perTopic) || perTopic < 10 || perTopic > 30) {
          throw new Error('Số câu hỏi theo chủ đề phải là số nguyên từ 10 đến 30.');
        }
        selectedBanks = topicBanks.filter(t => t.topicId === options.topicId);
        if (selectedBanks.length !== 1) {
          throw new Error('Vui lòng chọn một chủ đề hợp lệ.');
        }
      } else if (mode !== 'combined') {
        throw new Error('Loại đề không hợp lệ.');
      }

      const validationErrors = mode === 'combined' ? this.validateTopicBanks(topicBanks, perTopic) : [];
      selectedBanks.forEach(t => {
        if (t.validQuestions.length < perTopic) {
          validationErrors.push(
            `Chủ đề "${t.topicTitle || t.title}" chỉ có ${t.validQuestions.length} câu hợp lệ. Vui lòng chọn tối đa ${t.validQuestions.length} câu (tối thiểu 10 câu).`
          );
        }
      });

      if (validationErrors.length > 0) {
        throw new Error(validationErrors.join('\n'));
      }

      const totalPossibleCombinations = selectedBanks.reduce((acc, t) => {
        const n = t.validQuestions.length;
        return acc * (n > perTopic ? n : 1);
      }, 1);

      let prevFingerprint = null;
      if (avoidFingerprint && typeof sessionStorage !== 'undefined') {
        try {
          prevFingerprint = sessionStorage.getItem('hckt_quiz_fingerprint');
        } catch (e) {
          // ignore storage error
        }
      }

      let testsRawQuestions = null;
      let attempts = 0;
      const maxAttempts = totalPossibleCombinations > 1 ? 20 : 1;

      while (attempts < maxAttempts) {
        attempts++;
        testsRawQuestions = this.sampleBalancedQuestions(selectedBanks, numTests, perTopic);
        const currentFingerprint = this.getFingerprint(testsRawQuestions[0]);

        if (!prevFingerprint || currentFingerprint !== prevFingerprint || attempts >= maxAttempts) {
          if (typeof sessionStorage !== 'undefined') {
            try {
              sessionStorage.setItem('hckt_quiz_fingerprint', currentFingerprint);
            } catch (e) {}
          }
          break;
        }
      }

      const tests = testsRawQuestions.map((questionList, testIdx) => {
        const testNum = testIdx + 1;
        const questions = questionList.map((q, qIndex) => {
          const qNum = qIndex + 1;
          const shuffledOptData = this.shuffleQuestionOptions(q);

          return {
            q_num: qNum,
            id: q.id,
            orig_id: q.origNumber,
            topic_id: q.topicId,
            topic_title: q.topicTitle,
            clean_text: q.cleanText,
            explanation: q.explanation || '',
            choices: shuffledOptData.choices,
            correct_letter: shuffledOptData.correctLetter,
            correct_option_id: shuffledOptData.correctOptionId,
            correct_text: shuffledOptData.correctText,
          };
        });

        const topicCounts = {};
        questions.forEach(q => {
          topicCounts[q.topic_id] = (topicCounts[q.topic_id] || 0) + 1;
        });

        return {
          test_num: testNum,
          title: mode === 'topic' ? `Đề ${selectedBanks[0].topicTitle || selectedBanks[0].title} — số ${testNum}` : `Đề trắc nghiệm số ${testNum}`,
          total_questions: questions.length,
          topic_distribution: topicCounts,
          questions,
        };
      });

      return {
        tests,
        generatedAt: new Date().toISOString(),
        config: {
          numTests,
          questionsPerTest: selectedBanks.length * perTopic,
          perTopic,
          mode,
          topicId: mode === 'topic' ? options.topicId : null,
        },
        topicSummary: topicBanks.map(t => ({
          topicId: t.topicId,
          title: t.topicTitle || t.title,
          validCount: t.validQuestions.length,
          invalidCount: t.invalidCount,
          duplicateCount: t.duplicateCount,
        })),
      };
    }
  }

  // Export
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = QuizGenerator;
  } else {
    global.QuizGenerator = QuizGenerator;
  }
})(typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : globalThis));
