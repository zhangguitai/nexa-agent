import type { GroundingReport, SourceRef } from "../types";

const STOP_WORDS = new Set([
  "的", "了", "和", "是", "在", "我", "有", "也", "就", "不", "人", "都", "一", "一个", "上", "为",
  "这", "中", "对", "与", "及", "或", "等", "以", "可", "其", "之", "是", "并", "将", "可以", "需要",
  "the", "and", "for", "with", "that", "this"
]);

function extractTerms(text: string): string[] {
  const source = text.toLowerCase();
  const segments = source.match(/[\u4e00-\u9fa5]+|[a-z0-9]+/g) ?? [];
  const terms: string[] = [];
  for (const segment of segments) {
    if (/^[\u4e00-\u9fa5]+$/.test(segment)) {
      for (let i = 0; i < segment.length - 1; i += 1) {
        const bigram = segment.slice(i, i + 2);
        if (!STOP_WORDS.has(bigram)) terms.push(bigram);
      }
    } else if (segment.length > 1 && !STOP_WORDS.has(segment)) {
      terms.push(segment);
    }
  }
  return [...new Set(terms)];
}

export function computeGrounding(
  answer: string,
  sources: SourceRef[],
  evidenceTexts: string[] = [],
): GroundingReport {
  const text = String(answer || "");
  const citationNumbers = [...text.matchAll(/\[(\d+)\]/g)].map((match) => Number(match[1]));
  const validCitations = citationNumbers.filter((index) => index >= 1 && index <= sources.length);
  const validCitationCount = new Set(validCitations).size;
  const citationCoverage = sources.length ? Math.min(1, validCitationCount / sources.length) : 1;

  const evidence = evidenceTexts.join("\n").toLowerCase();
  const answerTerms = extractTerms(text);
  if (!sources.length && !evidence) {
    return {
      citationCount: citationNumbers.length,
      validCitationCount: 0,
      citationCoverage: 1,
      lexicalSupport: 1,
      verdict: "strong",
      unsupportedTerms: [],
    };
  }

  const supported = evidence ? answerTerms.filter((term) => evidence.includes(term)) : [];
  const unsupportedTerms = evidence
    ? answerTerms.filter((term) => !evidence.includes(term)).slice(0, 10)
    : [];
  const lexicalSupport = evidence && answerTerms.length ? supported.length / answerTerms.length : 0;
  const effectiveCitationCoverage = sources.length ? citationCoverage : 0;

  let verdict: GroundingReport["verdict"] = "weak";
  if (effectiveCitationCoverage >= 0.8 && lexicalSupport >= 0.5) verdict = "strong";
  else if (
    (effectiveCitationCoverage >= 0.4 && lexicalSupport >= 0.28) ||
    (citationNumbers.length === 0 && lexicalSupport >= 0.45)
  ) {
    verdict = "partial";
  }

  return {
    citationCount: citationNumbers.length,
    validCitationCount,
    citationCoverage: Number(effectiveCitationCoverage.toFixed(3)),
    lexicalSupport: Number(lexicalSupport.toFixed(3)),
    verdict,
    unsupportedTerms,
  };
}
