import React, { useState, useRef, useEffect } from 'react';
import client from '../../api/client';
import {
  Upload,
  X,
  FileText,
  Clock,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Minus,
  Trash2,
  Layers,
  RotateCcw,
} from 'lucide-react';
import { useGlobalTasks } from '../../context/GlobalTaskContext';

const MAX_CONCURRENCY = 2;

const cleanFileNameToSubject = (name = '') =>
  name
    .replace(/\.[^/.]+$/, '')
    .replace(/[-_]+/g, ' ')
    .trim()
    .slice(0, 40);

const UploadMaterialModal = ({ isOpen, onClose, onSuccess, initialCategory = 'quiz' }) => {
  const { reviewerTask, setReviewerTask, triggerIsland } = useGlobalTasks();

  const [fileItems, setFileItems] = useState([]); // [{ id, file, subject, status, message, data }]
  const [category, setCategory] = useState(initialCategory);
  const [questionCount, setQuestionCount] = useState(10);
  const [questionType, setQuestionType] = useState('multiple_choice');
  const [hasTimer, setHasTimer] = useState(false);
  const [timerMinutes, setTimerMinutes] = useState(15);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [resultPopup, setResultPopup] = useState(null); // { type: 'success' | 'partial' | 'error', title, message, items, firstSuccess }
  const formRef = useRef(null);

  useEffect(() => {
    if (reviewerTask.category) {
      setCategory(reviewerTask.category);
    }
  }, [reviewerTask.category]);

  if (!isOpen || reviewerTask.isMinimized) return null;

  const handleFileChange = (e) => {
    const selectedFiles = Array.from(e.target.files || []);
    if (selectedFiles.length === 0) return;

    const newEntries = selectedFiles.map((f, idx) => ({
      id: `f_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      file: f,
      subject: cleanFileNameToSubject(f.name),
      status: 'idle', // idle | queued | generating | success | error
      message: '',
      data: null,
    }));

    setFileItems((prev) => [...prev, ...newEntries]);
    setError('');
    // Reset input value so user can select the same file again if needed
    e.target.value = '';
  };

  const handleRemoveFile = (id) => {
    if (loading) return;
    setFileItems((prev) => prev.filter((item) => item.id !== id));
  };

  const handleUpdateSubject = (id, value) => {
    setFileItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, subject: value } : item))
    );
  };

  const handleMinimize = () => {
    setReviewerTask((prev) => ({
      ...prev,
      isOpen: true,
      isMinimized: true,
      generating: loading,
      file: fileItems[0]?.file || null,
      subject:
        fileItems.length > 1
          ? `${fileItems.length} Files Batch`
          : fileItems[0]?.subject || '',
    }));
  };

  const handleClose = () => {
    setResultPopup(null);
    setError('');
    setReviewerTask((prev) => ({
      ...prev,
      isOpen: false,
      isMinimized: false,
      generating: false,
    }));
    onClose();
  };

  const showFailurePopup = (msg) => {
    setError(msg);
    setResultPopup({
      type: 'error',
      title: 'Generation Failed',
      message: msg,
      items: [],
    });
    setReviewerTask((prev) => ({
      ...prev,
      generating: false,
      errorMessage: msg,
    }));
    triggerIsland({
      id: 'reviewer_gen_err_' + Date.now(),
      target: 'reviewer',
      type: 'error',
      title: 'Failed to Generate Reviewer',
      subtitle: msg,
    });
    if (formRef.current) {
      formRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const runBatchGeneration = async (targetItems) => {
    setLoading(true);
    setError('');

    const total = targetItems.length;
    const targetIds = new Set(targetItems.map((i) => i.id));

    // Mark target items as queued
    setFileItems((prev) =>
      prev.map((item) =>
        targetIds.has(item.id)
          ? { ...item, status: 'queued', message: 'Waiting in queue...' }
          : item
      )
    );

    // IMMEDIATELY open the live Generation Pop-up as soon as Generate Reviewer is clicked!
    setResultPopup({
      type: 'generating',
      title: total > 1 ? `Generating ${total} Reviewers...` : 'Generating AI Reviewer...',
      message:
        total > 1
          ? `Pinoproseso na nang sabay-sabay ang iyong ${total} files. Pakihintay lamang.`
          : `Sinusuri ng AI ang "${targetItems[0]?.subject?.trim()}" (${questionCount} questions)...`,
      total,
      completed: 0,
      items: targetItems.map((i) => ({
        id: i.id,
        subject: (i.subject || cleanFileNameToSubject(i.file.name) || 'Untitled').trim(),
        status: 'queued',
        message: 'Queued',
      })),
    });

    setReviewerTask((prev) => ({
      ...prev,
      isOpen: true,
      generating: true,
      file: targetItems[0]?.file || null,
      subject: total > 1 ? `${total} Reviewers (Batch)` : targetItems[0]?.subject?.trim() || '',
      errorMessage: '',
    }));

    triggerIsland({
      id: 'reviewer_gen',
      target: 'reviewer',
      type: 'generating',
      title: total > 1 ? `Generating ${total} Reviewers...` : 'Gine-generate ang Reviewer...',
      subtitle:
        total > 1
          ? `0 / ${total} completed (Sabay-sabay)`
          : `${targetItems[0]?.subject?.trim()} (${questionCount} items)`,
    });

    let completedCount = 0;
    const results = [];

    const updatePopupItem = (id, status, message, count = null) => {
      setResultPopup((prev) => {
        if (!prev || prev.type !== 'generating') return prev;
        const nextItems = (prev.items || []).map((it) =>
          it.id === id ? { ...it, status, message, count } : it
        );
        const doneNow = nextItems.filter((it) => it.status === 'success' || it.status === 'error').length;
        return {
          ...prev,
          completed: doneNow,
          items: nextItems,
        };
      });
    };

    const processSingleItem = async (item) => {
      const subjectName = (item.subject || cleanFileNameToSubject(item.file.name) || 'Untitled').trim();

      setFileItems((prev) =>
        prev.map((x) =>
          x.id === item.id ? { ...x, status: 'generating', message: 'AI Generating...' } : x
        )
      );
      updatePopupItem(item.id, 'generating', 'AI Generating...');

      try {
        const formData = new FormData();
        formData.append('file', item.file);
        formData.append('subject', subjectName);
        formData.append('category', category);
        formData.append('questionCount', questionCount);
        formData.append('questionTypePreference', questionType);
        formData.append('hasTimer', hasTimer);
        formData.append('timerDurationSeconds', hasTimer ? timerMinutes * 60 : 0);

        const res = await client.post('/reviewer/generate', formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });

        if (res.data?.success && res.data?.data) {
          const created = res.data.data;
          const qLen = created.questions?.length || created.questionCount || questionCount;
          setFileItems((prev) =>
            prev.map((x) =>
              x.id === item.id
                ? { ...x, status: 'success', message: `${qLen} questions ready`, data: created }
                : x
            )
          );
          updatePopupItem(item.id, 'success', `${qLen} Qs ready`, qLen);
          results.push({ id: item.id, subject: subjectName, ok: true, count: qLen, data: created });
        } else {
          const failMsg =
            res.data?.message || 'Hindi makapag-generate ng reviewer para sa file na ito.';
          setFileItems((prev) =>
            prev.map((x) =>
              x.id === item.id ? { ...x, status: 'error', message: failMsg } : x
            )
          );
          updatePopupItem(item.id, 'error', failMsg);
          results.push({ id: item.id, subject: subjectName, ok: false, message: failMsg });
        }
      } catch (err) {
        const msg =
          err.response?.data?.message ||
          err.message ||
          'Failed to process file and generate questions.';
        setFileItems((prev) =>
          prev.map((x) =>
            x.id === item.id ? { ...x, status: 'error', message: msg } : x
          )
        );
        updatePopupItem(item.id, 'error', msg);
        results.push({ id: item.id, subject: subjectName, ok: false, message: msg });
      } finally {
        completedCount += 1;
        if (total > 1 && completedCount < total) {
          triggerIsland({
            id: 'reviewer_gen',
            target: 'reviewer',
            type: 'generating',
            title: `Generating ${total} Reviewers...`,
            subtitle: `${completedCount} / ${total} completed`,
          });
        }
      }
    };

    // Controlled parallel worker pool (MAX_CONCURRENCY = 2 simultaneously)
    let cursor = 0;
    const workers = Array.from({ length: Math.min(MAX_CONCURRENCY, total) }, async () => {
      while (cursor < total) {
        const idx = cursor++;
        await processSingleItem(targetItems[idx]);
      }
    });

    await Promise.all(workers);

    const succeeded = results.filter((r) => r.ok);
    const failed = results.filter((r) => !r.ok);

    setReviewerTask((prev) => ({
      ...prev,
      generating: false,
      isMinimized: false,
    }));

    if (succeeded.length > 0 && typeof onSuccess === 'function') {
      onSuccess(succeeded[0].data);
    }

    if (succeeded.length === total) {
      const single = total === 1 ? succeeded[0] : null;
      triggerIsland({
        id: 'reviewer_gen_done_' + Date.now(),
        target: 'reviewer',
        type: 'success',
        title: total > 1 ? `${total} Reviewers Generated!` : 'Reviewer Generated!',
        subtitle: single
          ? `Matagumpay na nagawa ang ${single.count} questions para sa ${single.subject}.`
          : `Handa na ang lahat ng ${total} reviewers sa Exam Reviewer tab.`,
      });

      setResultPopup({
        type: 'success',
        title: total > 1 ? `${total}/${total} Reviewers Generated!` : 'Reviewer Generated Successfully!',
        message: single
          ? `Handa na ang iyong ${category.toUpperCase()} reviewer para sa ${single.subject} (${single.count} questions).`
          : `Matagumpay na na-generate nang sabay-sabay ang lahat ng ${total} reviewers!`,
        items: results,
        firstSuccess: succeeded[0].data,
      });
    } else if (succeeded.length > 0 && failed.length > 0) {
      triggerIsland({
        id: 'reviewer_gen_partial_' + Date.now(),
        target: 'reviewer',
        type: 'warning',
        title: `${succeeded.length}/${total} Reviewers Generated`,
        subtitle: `${failed.length} file(s) ang nag-fail. Puwede mong i-retry.`,
      });

      setResultPopup({
        type: 'partial',
        title: `${succeeded.length} Succeeded, ${failed.length} Failed`,
        message: 'May ilang files na hindi na-process. Puwede mong i-retry ang nag-fail na files.',
        items: results,
        firstSuccess: succeeded[0].data,
      });
    } else {
      const firstErr = failed[0]?.message || 'Failed to generate reviewers.';
      showFailurePopup(firstErr);
      setResultPopup({
        type: 'error',
        title: 'Generation Failed',
        message: firstErr,
        items: results,
      });
    }

    setLoading(false);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (fileItems.length === 0) {
      showFailurePopup('Pumili muna ng isa o maraming files na ia-upload (.pdf, .docx, .pptx, o .txt).');
      return;
    }

    const missingSubject = fileItems.find((item) => !item.subject.trim());
    if (missingSubject) {
      showFailurePopup(`Ilagay muna ang Subject / Course Name para sa "${missingSubject.file.name}".`);
      return;
    }

    if (!navigator.onLine) {
      showFailurePopup('Walang internet connection. Kailangan ng internet para makapag-generate ng AI questions gamit ang Gemini.');
      return;
    }

    await runBatchGeneration(fileItems);
  };

  const handleRetryFailed = async () => {
    const failedItems = fileItems.filter((item) => item.status === 'error');
    if (failedItems.length === 0) {
      setResultPopup(null);
      return;
    }
    await runBatchGeneration(failedItems);
  };

  const totalFiles = fileItems.length;
  const doneFiles = fileItems.filter((i) => i.status === 'success').length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-md animate-in fade-in duration-200">
      <div className="w-full max-w-xl glass-surface rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header with Minimize */}
        <div className="p-6 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white shadow-md shadow-blue-500/25">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white flex items-center gap-2">
                <span>Generate AI Reviewer</span>
                <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-600 dark:text-blue-400">
                  Batch Ready
                </span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                Upload 1 or multiple files simultaneously — AI generates them in parallel.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={handleMinimize}
              className="p-2 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              title="I-minimize (Magpapatuloy sa background kahit lumipat ng page)"
            >
              <Minus className="w-5 h-5" />
            </button>
            <button
              onClick={handleClose}
              className="p-2 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Form Body */}
        <form ref={formRef} onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-5">
          {error && (
            <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 flex items-start gap-3 text-rose-700 dark:text-rose-300 text-xs animate-in slide-in-from-top duration-200">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-rose-500" />
              <div className="flex-1">
                <p className="font-bold">Error Generating Reviewer</p>
                <p className="mt-0.5 leading-relaxed">{error}</p>
              </div>
            </div>
          )}

          {/* Multi-File Drag / Drop area */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="block text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Upload Study Materials (.pdf, .docx, .pptx, .txt)
              </label>
              {totalFiles > 0 && (
                <span className="text-[11px] font-bold text-blue-600 dark:text-blue-400 flex items-center gap-1">
                  <Layers className="w-3.5 h-3.5" />
                  {totalFiles} {totalFiles === 1 ? 'file' : 'files'} selected
                </span>
              )}
            </div>

            <label className="border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 rounded-3xl p-5 flex flex-col items-center justify-center cursor-pointer transition-colors bg-slate-50/50 dark:bg-slate-900/40">
              <input
                type="file"
                accept=".pdf,.docx,.pptx,.txt"
                multiple
                disabled={loading}
                onChange={handleFileChange}
                className="hidden"
              />
              <div className="text-center space-y-1.5">
                <div className="p-2.5 bg-blue-50 dark:bg-blue-950/60 text-blue-600 rounded-2xl w-fit mx-auto">
                  <Upload className="w-5 h-5" />
                </div>
                <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {totalFiles > 0
                    ? 'Click to add more files (Multi-select supported)'
                    : 'Click to browse 1 or multiple notes, slides, or PDFs'}
                </p>
                <p className="text-[10px] text-slate-400">
                  Puwede kang pumili nang sabay-sabay &bull; Max 25MB per file
                </p>
              </div>
            </label>
          </div>

          {/* Selected Files Queue with Individual Subject Inputs & Live Status */}
          {totalFiles > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Files & Subject Names ({doneFiles}/{totalFiles} Done)
                </span>
                {!loading && totalFiles > 1 && (
                  <button
                    type="button"
                    onClick={() => setFileItems([])}
                    className="text-[11px] font-bold text-rose-500 hover:underline cursor-pointer"
                  >
                    Clear All
                  </button>
                )}
              </div>

              <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                {fileItems.map((item) => (
                  <div
                    key={item.id}
                    className={`p-3 rounded-2xl border transition-all space-y-2 ${
                      item.status === 'success'
                        ? 'bg-emerald-50/60 dark:bg-emerald-950/25 border-emerald-200 dark:border-emerald-800/60'
                        : item.status === 'error'
                        ? 'bg-rose-50/60 dark:bg-rose-950/25 border-rose-200 dark:border-rose-800/60'
                        : item.status === 'generating'
                        ? 'bg-blue-50/60 dark:bg-blue-950/25 border-blue-300 dark:border-blue-800/60'
                        : 'bg-slate-50/80 dark:bg-slate-800/50 border-slate-200/80 dark:border-slate-700/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <FileText className="w-4 h-4 text-blue-500 shrink-0" />
                        <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                          {item.file.name}
                        </span>
                        <span className="text-[10px] text-slate-400 shrink-0">
                          {(item.file.size / (1024 * 1024)).toFixed(1)} MB
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {item.status === 'generating' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/15 text-blue-600 dark:text-blue-400">
                            <Loader2 className="w-3 h-3 animate-spin" />
                            Generating
                          </span>
                        )}
                        {item.status === 'queued' && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                            Queued
                          </span>
                        )}
                        {item.status === 'success' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                            <CheckCircle2 className="w-3 h-3" />
                            Done
                          </span>
                        )}
                        {item.status === 'error' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-600 dark:text-rose-400">
                            <AlertCircle className="w-3 h-3" />
                            Failed
                          </span>
                        )}
                        {!loading && (
                          <button
                            type="button"
                            onClick={() => handleRemoveFile(item.id)}
                            className="p-1 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                            title="Remove file"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <input
                      type="text"
                      disabled={loading}
                      value={item.subject}
                      onChange={(e) => handleUpdateSubject(item.id, e.target.value)}
                      placeholder="Subject / Course Name (e.g. IT101, Data Structures)"
                      className="w-full bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60"
                    />

                    {item.message && item.status !== 'idle' && (
                      <p
                        className={`text-[11px] font-medium ${
                          item.status === 'error'
                            ? 'text-rose-600 dark:text-rose-400'
                            : item.status === 'success'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {item.message}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Category Toggle */}
          <div>
            <label className="block text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
              Category
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => setCategory('quiz')}
                className={`py-3 rounded-2xl font-bold text-xs transition-all cursor-pointer ${
                  category === 'quiz'
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-500/20'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                📝 Quiz (Quick Practice)
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => setCategory('exam')}
                className={`py-3 rounded-2xl font-bold text-xs transition-all cursor-pointer ${
                  category === 'exam'
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-500/20'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                🎓 Major Exam Simulator
              </button>
            </div>
          </div>

          {/* Question Count */}
          <div>
            <label className="block text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
              Number of Questions (Per File)
            </label>
            <div className="grid grid-cols-3 gap-2">
              {[10, 25, 50].map((num) => (
                <button
                  key={num}
                  type="button"
                  disabled={loading}
                  onClick={() => setQuestionCount(num)}
                  className={`py-2.5 rounded-2xl font-bold text-xs transition-all cursor-pointer ${
                    questionCount === num
                      ? 'bg-blue-600 text-white shadow-md shadow-blue-500/20'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {num} Questions
                </button>
              ))}
            </div>
          </div>

          {/* Question Format */}
          <div>
            <label className="block text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
              Question Format
            </label>
            <div className="grid grid-cols-2 gap-2 text-xs">
              {[
                { id: 'multiple_choice', label: '🔘 Multiple Choice Only' },
                { id: 'identification', label: '✍️ Identification Only' },
                { id: 'enumeration', label: '📋 Enumeration Only' },
                { id: 'mixed', label: '🔀 Mixed / Halo-halo' },
              ].map((fmt) => (
                <button
                  key={fmt.id}
                  type="button"
                  disabled={loading}
                  onClick={() => setQuestionType(fmt.id)}
                  className={`p-3 rounded-2xl font-bold border transition-all text-left flex items-center cursor-pointer ${
                    questionType === fmt.id
                      ? 'border-blue-600 bg-blue-50/60 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400'
                      : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  {fmt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Timer Toggle */}
          <div className="flex items-center justify-between p-3.5 rounded-2xl bg-slate-100/60 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2.5 text-xs font-bold text-slate-700 dark:text-slate-300">
              <Clock className="w-4 h-4 text-blue-500" />
              <span>Timer Setting</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => setHasTimer(!hasTimer)}
                className={`px-3 py-1.5 rounded-xl font-bold text-xs transition-colors cursor-pointer ${
                  hasTimer
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                {hasTimer ? 'Timer Active' : 'OFF TIME (Chill Mode)'}
              </button>
            </div>
          </div>

          {/* Footer Submit and Minimize buttons — thumb-friendly stacked layout on mobile */}
          <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800/80">
            <button
              type="button"
              onClick={handleMinimize}
              className="text-xs text-blue-600 dark:text-blue-400 font-bold hover:underline flex items-center justify-center sm:justify-start gap-1.5 py-1 cursor-pointer"
            >
              <Minus className="w-4 h-4" />
              <span>I-minimize habang nag-aantay</span>
            </button>

            <div className="flex flex-col-reverse sm:flex-row gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={handleClose}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading || totalFiles === 0}
                className="w-full sm:w-auto px-6 py-2.5 rounded-xl btn-luxury text-xs font-bold disabled:opacity-40 flex items-center justify-center gap-2 cursor-pointer transition-all"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>
                      {totalFiles > 1
                        ? `Generating (${doneFiles}/${totalFiles})...`
                        : `AI Generating (${questionCount} Items)...`}
                    </span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>
                      {totalFiles > 1 ? `Generate ${totalFiles} Reviewers` : 'Generate Reviewer'}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>

        {/* Immediate Live Generating / Success / Partial / Failed Pop-up Overlay */}
        {resultPopup && (
          <div className="fixed inset-0 z-[9995] flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-md animate-in fade-in duration-200">
            <div className="w-full max-w-md glass-surface rounded-3xl shadow-2xl p-6 text-center space-y-4 animate-in zoom-in-95 duration-200">
              <div
                className={`w-16 h-16 mx-auto rounded-2xl flex items-center justify-center shadow-lg ${
                  resultPopup.type === 'generating'
                    ? 'bg-blue-100 dark:bg-blue-950/80 text-blue-600 dark:text-blue-400 ring-4 ring-blue-500/20'
                    : resultPopup.type === 'success'
                    ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400 ring-4 ring-emerald-500/20'
                    : resultPopup.type === 'partial'
                    ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-600 dark:text-amber-400 ring-4 ring-amber-500/20'
                    : 'bg-rose-100 dark:bg-rose-950/70 text-rose-600 dark:text-rose-400 ring-4 ring-rose-500/20'
                }`}
              >
                {resultPopup.type === 'generating' ? (
                  <Loader2 className="w-9 h-9 animate-spin" />
                ) : resultPopup.type === 'success' ? (
                  <CheckCircle2 className="w-9 h-9" />
                ) : (
                  <AlertCircle className="w-9 h-9" />
                )}
              </div>

              <div className="space-y-1.5">
                <h3 className="text-lg font-black text-slate-900 dark:text-white">
                  {resultPopup.title}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {resultPopup.message}
                </p>
              </div>

              {/* Live progress bar while generating */}
              {resultPopup.type === 'generating' && (
                <div className="space-y-1.5">
                  <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-blue-600 via-indigo-500 to-blue-400 transition-all duration-500 shimmer-effect"
                      style={{
                        width: `${Math.max(
                          12,
                          Math.round(((resultPopup.completed || 0) / Math.max(1, resultPopup.total || 1)) * 100)
                        )}%`,
                      }}
                    />
                  </div>
                  <p className="text-[11px] font-bold text-blue-600 dark:text-blue-400">
                    {resultPopup.completed || 0} / {resultPopup.total || 1} completed
                  </p>
                </div>
              )}

              {/* Live per-file status list during generation or batch completion */}
              {resultPopup.items && resultPopup.items.length > 0 && (
                <div className="text-left max-h-40 overflow-y-auto space-y-1.5 p-2.5 rounded-2xl bg-slate-100/80 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800">
                  {resultPopup.items.map((r) => (
                    <div
                      key={r.id}
                      className="flex items-center justify-between gap-2 text-xs px-2 py-1 rounded-lg"
                    >
                      <span className="font-bold text-slate-800 dark:text-slate-200 truncate">
                        {r.subject}
                      </span>
                      {resultPopup.type === 'generating' ? (
                        r.status === 'generating' ? (
                          <span className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 font-bold shrink-0">
                            <Loader2 className="w-3 h-3 animate-spin" />
                            Generating
                          </span>
                        ) : r.status === 'success' ? (
                          <span className="text-emerald-600 dark:text-emerald-400 font-bold shrink-0">
                            ✅ {r.count} Qs
                          </span>
                        ) : r.status === 'error' ? (
                          <span className="text-rose-600 dark:text-rose-400 font-bold shrink-0">
                            ❌ Failed
                          </span>
                        ) : (
                          <span className="text-slate-400 font-semibold shrink-0">Queued</span>
                        )
                      ) : r.ok ? (
                        <span className="text-emerald-600 dark:text-emerald-400 font-bold shrink-0">
                          ✅ {r.count} Qs
                        </span>
                      ) : (
                        <span className="text-rose-600 dark:text-rose-400 font-bold shrink-0">
                          ❌ Failed
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div className="pt-2 flex flex-col gap-2">
                {resultPopup.type === 'generating' && (
                  <button
                    type="button"
                    onClick={handleMinimize}
                    className="w-full py-2.5 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                  >
                    <Minus className="w-4 h-4" />
                    <span>I-minimize sa Background</span>
                  </button>
                )}
                {resultPopup.type === 'success' && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const firstData = resultPopup.firstSuccess;
                        setResultPopup(null);
                        setFileItems([]);
                        setReviewerTask((prev) => ({
                          ...prev,
                          isOpen: false,
                          isMinimized: false,
                          generating: false,
                          generatedData: firstData,
                        }));
                        onClose();
                      }}
                      className="w-full py-3 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-xs font-extrabold shadow-md shadow-emerald-500/25 active:scale-95 transition-all cursor-pointer"
                    >
                      {resultPopup.items?.length > 1 ? 'Open First Reviewer' : 'Start Reviewer Now'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const firstData = resultPopup.firstSuccess;
                        setResultPopup(null);
                        setFileItems([]);
                        setReviewerTask((prev) => ({
                          ...prev,
                          isOpen: false,
                          isMinimized: false,
                          generating: false,
                          viewAnswerKeyData: firstData,
                        }));
                        onClose();
                      }}
                      className="w-full py-2.5 rounded-2xl bg-teal-500/12 border border-teal-500/25 hover:bg-teal-500/20 text-teal-700 dark:text-teal-300 text-xs font-bold transition-all cursor-pointer"
                    >
                      View Questionnaire & Answer Key Table
                    </button>
                  </>
                )}

                {resultPopup.type === 'partial' && (
                  <>
                    <button
                      type="button"
                      onClick={handleRetryFailed}
                      className="w-full py-3 rounded-2xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-extrabold shadow-md shadow-amber-500/25 flex items-center justify-center gap-1.5 active:scale-95 transition-all cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4" />
                      <span>Retry Failed Files</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setResultPopup(null);
                        setFileItems([]);
                        handleClose();
                      }}
                      className="w-full py-2.5 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold cursor-pointer"
                    >
                      View Generated Reviewers
                    </button>
                  </>
                )}

                {resultPopup.type === 'error' && (
                  <>
                    <button
                      type="button"
                      onClick={() => setResultPopup(null)}
                      className="w-full py-3 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold shadow-md shadow-rose-500/25 active:scale-95 transition-all cursor-pointer"
                    >
                      Try Again
                    </button>
                    <button
                      type="button"
                      onClick={handleClose}
                      className="w-full py-2.5 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-bold transition-all cursor-pointer"
                    >
                      Close
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default UploadMaterialModal;
