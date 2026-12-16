import React, { useState } from 'react';
import {
  ChevronLeft,
  KeyRound,
  FileText,
  Columns2,
  Eye,
  EyeOff,
  Copy,
  Check,
  Printer,
  Play,
  Table2,
} from 'lucide-react';

const getAnswerText = (q) => {
  if (!q) return '—';
  if (q.type === 'multiple_choice' && Array.isArray(q.a) && q.a.length > 0) {
    const idx = typeof q.c === 'number' && q.c >= 0 && q.c < q.a.length ? q.c : 0;
    const letter = String.fromCharCode(65 + idx);
    return `${letter}. ${q.a[idx]}`;
  }
  if (q.type === 'enumeration' && Array.isArray(q.expectedItems) && q.expectedItems.length > 0) {
    return q.expectedItems.join(', ');
  }
  return q.expectedAnswer || '—';
};

const getShortAnswerBadge = (q) => {
  if (!q) return '—';
  if (q.type === 'multiple_choice' && Array.isArray(q.a) && q.a.length > 0) {
    const idx = typeof q.c === 'number' && q.c >= 0 && q.c < q.a.length ? q.c : 0;
    return String.fromCharCode(65 + idx);
  }
  if (q.type === 'enumeration' && Array.isArray(q.expectedItems) && q.expectedItems.length > 0) {
    return `${q.expectedItems.length} items`;
  }
  return 'Term';
};

const AnswerKeyTableView = ({ material, onBack, onStartExam }) => {
  // 'table' | 'questionnaire' | 'split'
  const [viewMode, setViewMode] = useState('table');
  const [hideAnswers, setHideAnswers] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!material) return null;
  const questions = material.questions || [];

  const handleCopyAnswerKey = async () => {
    const lines = [
      `ANSWER KEY — ${material.subject} (${material.title})`,
      '========================================',
      ...questions.map((q, idx) => `${idx + 1}. ${getAnswerText(q)}`),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (_) {}
  };

  const renderQuestionnaireList = () => (
    <div className="glass-surface rounded-3xl p-5 sm:p-6 space-y-4">
      <div className="flex items-center justify-between pb-3 border-b border-slate-200/70 dark:border-slate-800/80">
        <div className="flex items-center gap-2">
          <FileText className="w-4 h-4 text-blue-500" />
          <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
            Questionnaire ({questions.length} Items)
          </h3>
        </div>
        <span className="text-[11px] font-semibold text-slate-400">
          Questions Only • No Answers Shown
        </span>
      </div>

      <div className="space-y-4">
        {questions.map((q, idx) => (
          <div
            key={idx}
            className="p-4 rounded-2xl bg-slate-50/70 dark:bg-slate-900/50 border border-slate-200/70 dark:border-slate-800/80 space-y-2.5"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white leading-relaxed">
                <span className="tabular-nums text-teal-600 dark:text-teal-400 mr-2">
                  {idx + 1}.
                </span>
                {q.q}
              </p>
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-slate-200/70 dark:bg-slate-800 text-slate-500 dark:text-slate-400 shrink-0">
                {(q.type || 'multiple_choice').replace('_', ' ')}
              </span>
            </div>

            {q.type === 'multiple_choice' && Array.isArray(q.a) && q.a.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pl-4 pt-1">
                {q.a.map((choice, cIdx) => (
                  <div
                    key={cIdx}
                    className="text-xs text-slate-600 dark:text-slate-300 px-3 py-1.5 rounded-xl bg-white/70 dark:bg-slate-950/40 border border-slate-200/60 dark:border-slate-800/70"
                  >
                    <strong className="text-slate-900 dark:text-slate-100 mr-1.5">
                      {String.fromCharCode(65 + cIdx)}.
                    </strong>
                    {choice}
                  </div>
                ))}
              </div>
            ) : (
              <div className="pl-4 pt-1">
                <div className="h-7 border-b border-dashed border-slate-300 dark:border-slate-700 w-full max-w-sm flex items-end pb-1 text-[10px] text-slate-400">
                  {q.type === 'enumeration'
                    ? `Answer (${(q.expectedItems || []).length || 3} items):`
                    : 'Answer:'}
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );

  const renderAnswerKeyTable = (compact = false) => (
    <div className="glass-surface rounded-3xl overflow-hidden">
      <div className="p-4 sm:p-6 border-b border-slate-200/70 dark:border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-teal-500 shrink-0" />
          <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
            Table of Answer Key
          </h3>
          <span className="text-[11px] font-bold tabular-nums px-2 py-0.5 rounded-full bg-teal-500/15 text-teal-700 dark:text-teal-300 shrink-0">
            {questions.length} Keys
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setHideAnswers(!hideAnswers)}
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
          >
            {hideAnswers ? <Eye className="w-3.5 h-3.5 text-teal-500" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span>{hideAnswers ? 'Reveal' : 'Hide'}</span>
          </button>

          <button
            type="button"
            onClick={handleCopyAnswerKey}
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 rounded-xl text-xs font-semibold bg-teal-500/12 text-teal-700 dark:text-teal-300 border border-teal-500/25 hover:bg-teal-500/20 transition-colors cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copied!' : 'Copy Keys'}</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
            title="Print Questionnaire & Answer Key"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print</span>
          </button>
        </div>
      </div>

      {/* Mobile Phone Card Stack (Zero Horizontal Scroll) */}
      <div className="md:hidden divide-y divide-slate-200/60 dark:divide-slate-800/70">
        {questions.map((q, idx) => (
          <div key={idx} className="p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-xs font-bold tabular-nums px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                #{idx + 1}
              </span>
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                {(q.type || 'multiple_choice').replace('_', ' ')}
              </span>
            </div>

            <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 leading-relaxed">
              {q.q}
            </p>

            <div
              onClick={() => hideAnswers && setHideAnswers(false)}
              className={`p-2.5 rounded-xl bg-teal-500/10 border border-teal-500/25 text-xs text-teal-800 dark:text-teal-200 font-bold transition-all ${
                hideAnswers ? 'blur-sm select-none cursor-pointer' : ''
              }`}
            >
              <span className="text-[10px] uppercase tracking-wider text-teal-600 dark:text-teal-400 block mb-0.5">
                Answer Key
              </span>
              <span className="leading-snug break-words">{getAnswerText(q)}</span>
            </div>

            {q.explanation && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                <strong className="text-slate-700 dark:text-slate-300">Explanation:</strong> {q.explanation}
              </p>
            )}
          </div>
        ))}
      </div>

      {/* Tablet & Desktop Responsive Table */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/70 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <th className="py-3.5 px-4 w-12 text-center">#</th>
              {!compact && <th className="py-3.5 px-4 w-28">Type</th>}
              {!compact && <th className="py-3.5 px-4">Question</th>}
              <th className="py-3.5 px-4">Answer Key</th>
              {!compact && <th className="py-3.5 px-4">Explanation</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800/70 text-xs">
            {questions.map((q, idx) => (
              <tr
                key={idx}
                className="hover:bg-teal-500/[0.04] dark:hover:bg-teal-400/[0.04] transition-colors"
              >
                <td className="py-3.5 px-4 text-center font-mono font-bold tabular-nums text-slate-500 dark:text-slate-400 align-top">
                  {idx + 1}
                </td>

                {!compact && (
                  <td className="py-3.5 px-4 align-top">
                    <span className="inline-block px-2 py-0.5 rounded-md text-[10px] font-bold uppercase bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {(q.type || 'multiple_choice').replace('_', ' ')}
                    </span>
                  </td>
                )}

                {!compact && (
                  <td className="py-3.5 px-4 align-top text-slate-800 dark:text-slate-200 font-medium leading-relaxed max-w-xs">
                    {q.q}
                  </td>
                )}

                <td className="py-3.5 px-4 align-top">
                  <div
                    className={`inline-flex items-start gap-2 px-3 py-1.5 rounded-xl bg-teal-500/10 border border-teal-500/25 text-teal-800 dark:text-teal-200 font-bold transition-all ${
                      hideAnswers ? 'blur-sm select-none hover:blur-none cursor-pointer' : ''
                    }`}
                    title={hideAnswers ? 'Hover to peek at answer' : ''}
                  >
                    {compact && (
                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-teal-500/20 text-teal-700 dark:text-teal-300 shrink-0">
                        {getShortAnswerBadge(q)}
                      </span>
                    )}
                    <span className="leading-snug">{getAnswerText(q)}</span>
                  </div>
                </td>

                {!compact && (
                  <td className="py-3.5 px-4 align-top text-slate-500 dark:text-slate-400 leading-relaxed max-w-sm">
                    {q.explanation || '—'}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>Back to Reviewer</span>
        </button>

        <div className="flex items-center gap-2">
          {onStartExam && (
            <button
              onClick={() => onStartExam(material)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold btn-luxury cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Take Interactive Exam</span>
            </button>
          )}
        </div>
      </div>

      {/* Material Header Card */}
      <div className="spotlight-card rounded-3xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-teal-500/12 border border-teal-500/25 text-teal-700 dark:text-teal-300">
              {material.category === 'exam' ? 'Major Exam' : 'Quiz'} • Answer Key Ready
            </span>
            {material.sourceFileName && (
              <span className="text-xs text-slate-400 truncate max-w-xs">
                Source: {material.sourceFileName}
              </span>
            )}
          </div>
          <h2 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white">
            {material.subject} — {material.title}
          </h2>
        </div>

        {/* Separated View Mode Switcher */}
        <div className="grid grid-cols-2 lg:inline-flex items-center gap-1 p-1 rounded-2xl bg-slate-100/90 dark:bg-slate-900/80 border border-slate-200/70 dark:border-slate-800 w-full sm:w-auto shrink-0">
          <button
            type="button"
            onClick={() => setViewMode('table')}
            className={`px-3 py-2 sm:py-1.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              viewMode === 'table'
                ? 'bg-white dark:bg-slate-800 text-teal-600 dark:text-teal-400 shadow-xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Table2 className="w-3.5 h-3.5" />
            <span>Answer Key</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('questionnaire')}
            className={`px-3 py-2 sm:py-1.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              viewMode === 'questionnaire'
                ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Questionnaire</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('split')}
            className={`hidden lg:flex px-3 py-1.5 rounded-xl text-xs font-semibold items-center gap-1.5 transition-all cursor-pointer ${
              viewMode === 'split'
                ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Columns2 className="w-3.5 h-3.5" />
            <span>Split View</span>
          </button>
        </div>
      </div>

      {/* Rendered Separated Views */}
      {viewMode === 'table' && renderAnswerKeyTable(false)}
      {viewMode === 'questionnaire' && renderQuestionnaireList()}
      {viewMode === 'split' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-7">{renderQuestionnaireList()}</div>
          <div className="lg:col-span-5 lg:sticky lg:top-6">{renderAnswerKeyTable(true)}</div>
        </div>
      )}
    </div>
  );
};

export default AnswerKeyTableView;
