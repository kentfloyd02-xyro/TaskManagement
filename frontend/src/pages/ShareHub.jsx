import React, { useState, useEffect } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import client from '../api/client';
import {
  Share2,
  Download,
  Copy,
  Check,
  Trash2,
  Inbox,
  Send,
  Calendar,
  BookOpen,
  CheckSquare,
  GraduationCap,
  Search,
  Loader2,
  AlertCircle,
  CheckCircle2,
  X,
} from 'lucide-react';
import UserAvatar from '../components/common/UserAvatar';
import ShareDataModal from '../components/share/ShareDataModal';

const TYPE_INFO = {
  reviewer: { label: 'Quiz / Reviewer', icon: GraduationCap, route: '/exam', color: 'text-indigo-500 bg-indigo-500/12' },
  schedule: { label: 'Class Schedule', icon: Calendar, route: '/schedule', color: 'text-blue-500 bg-blue-500/12' },
  subject: { label: 'Subjects', icon: BookOpen, route: '/subjects', color: 'text-emerald-500 bg-emerald-500/12' },
  task: { label: 'Tasks', icon: CheckSquare, route: '/tasks', color: 'text-amber-500 bg-amber-500/12' },
};

const ShareHub = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState('incoming'); // 'incoming' | 'sent'
  const [incoming, setIncoming] = useState([]);
  const [sent, setSent] = useState([]);
  const [loadingInbox, setLoadingInbox] = useState(true);

  // Import by Code state
  const [codeInput, setCodeInput] = useState('');
  const [previewPkg, setPreviewPkg] = useState(null);
  const [lookingUp, setLookingUp] = useState(false);
  const [importingCode, setImportingCode] = useState('');
  const [feedback, setFeedback] = useState(null); // { type: 'success' | 'error', text }
  const [copiedId, setCopiedId] = useState('');

  // Quick Share modal state
  const [shareModal, setShareModal] = useState({ isOpen: false, type: 'schedule', label: '' });

  const fetchInbox = async () => {
    try {
      setLoadingInbox(true);
      const res = await client.get('/share/inbox');
      if (res.data?.success) {
        setIncoming(res.data.incoming || []);
        setSent(res.data.sent || []);
      }
    } catch (err) {
      console.warn('Share inbox fetch notice:', err);
    } finally {
      setLoadingInbox(false);
    }
  };

  useEffect(() => {
    fetchInbox();
  }, []);

  // Auto-lookup if user opened a shared link like /share?code=K7M9P2
  useEffect(() => {
    const urlCode = searchParams.get('code');
    if (urlCode) {
      const clean = urlCode.trim().toUpperCase();
      setCodeInput(clean);
      handleLookupCode(clean);
    }
  }, [searchParams]);

  const handleLookupCode = async (rawCode) => {
    const clean = (rawCode || codeInput || '').trim().toUpperCase();
    if (!clean) return;
    setLookingUp(true);
    setFeedback(null);
    setPreviewPkg(null);
    try {
      const res = await client.get(`/share/code/${clean}`);
      if (res.data?.success && res.data?.data) {
        setPreviewPkg(res.data.data);
      } else {
        setFeedback({ type: 'error', text: res.data?.message || 'Invalid share code.' });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.response?.data?.message || `Walang nakitang shared data para sa code "${clean}".`,
      });
    } finally {
      setLookingUp(false);
    }
  };

  const handleImportCode = async (code, redirectType = null) => {
    setImportingCode(code);
    setFeedback(null);
    try {
      const res = await client.post(`/share/import/${code}`);
      if (res.data?.success) {
        setFeedback({
          type: 'success',
          text: res.data.message || 'Matagumpay na na-import sa account mo!',
          route: TYPE_INFO[res.data.type || redirectType]?.route || '/dashboard',
        });
        setPreviewPkg(null);
        setCodeInput('');
        if (searchParams.get('code')) {
          setSearchParams({});
        }
        fetchInbox();
      } else {
        setFeedback({ type: 'error', text: res.data?.message || 'Hindi ma-import ang data.' });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.response?.data?.message || 'Error importing shared data.',
      });
    } finally {
      setImportingCode('');
    }
  };

  const handleDecline = async (id) => {
    try {
      await client.post(`/share/decline/${id}`);
      setIncoming((prev) => prev.filter((item) => item._id !== id));
    } catch (_) {}
  };

  const handleDeleteSent = async (id) => {
    if (!window.confirm('Burahin ang share code na ito? Hindi na ito magagamit ng iba.')) return;
    try {
      await client.delete(`/share/${id}`);
      setSent((prev) => prev.filter((item) => item._id !== id));
    } catch (_) {}
  };

  const handleCopy = async (text, key) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      setTimeout(() => setCopiedId(''), 1800);
    } catch (_) {}
  };

  const pendingIncomingCount = incoming.filter((i) => i.status === 'pending').length;

  return (
    <div className="max-w-5xl mx-auto space-y-6 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-3 border-b border-slate-200/70 dark:border-slate-800/70">
        <div>
          <h1 className="font-display text-2xl md:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight flex items-center gap-3">
            <span className="p-2.5 rounded-2xl bg-gradient-to-br from-blue-600 via-sky-500 to-teal-400 text-white shadow-lg shadow-teal-500/20">
              <Share2 className="w-5 h-5" />
            </span>
            Classmate Share Hub
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1 font-medium">
            Share or import Class Schedules, Quizzes, Exam Reviewers, Subjects, and Tasks via 6-character code or direct send.
          </p>
        </div>
      </div>

      {/* Feedback Toast Banner */}
      {feedback && (
        <div
          className={`p-4 rounded-2xl border flex items-center justify-between gap-3 text-xs font-bold animate-in fade-in duration-200 ${
            feedback.type === 'success'
              ? 'bg-emerald-500/12 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-500/12 border-rose-500/30 text-rose-700 dark:text-rose-300'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-500" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-500" />
            )}
            <span>{feedback.text}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {feedback.route && (
              <button
                onClick={() => navigate(feedback.route)}
                className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold cursor-pointer"
              >
                Tingnan Ngayon
              </button>
            )}
            <button onClick={() => setFeedback(null)} className="p-1 opacity-70 hover:opacity-100 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Import by 6-Character Share Code */}
      <div className="spotlight-card rounded-3xl p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
            <Download className="w-4 h-4 text-blue-500" />
            <span>Import gamit ang 6-Character Share Code</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            I-paste ang code na ibinigay ng classmate mo para ma-clone sa sarili mong account.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleLookupCode(codeInput);
          }}
          className="flex flex-col sm:flex-row gap-2.5"
        >
          <input
            type="text"
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
            placeholder="Hal. K7M9P2"
            maxLength={10}
            className="flex-1 bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700/80 rounded-2xl px-4 py-3 text-sm font-mono font-black tracking-widest uppercase text-slate-900 dark:text-white placeholder:text-slate-400 placeholder:font-sans placeholder:tracking-normal focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <button
            type="submit"
            disabled={lookingUp || !codeInput.trim()}
            className="px-6 py-3 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white text-xs font-extrabold shadow-md shadow-blue-500/20 disabled:opacity-40 flex items-center justify-center gap-2 cursor-pointer transition-all"
          >
            {lookingUp ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            <span>Preview Code</span>
          </button>
        </form>

        {/* Preview Card before importing */}
        {previewPkg && (
          <div className="p-4 sm:p-5 rounded-2xl bg-blue-500/8 border border-blue-500/25 space-y-4 animate-in fade-in duration-200">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <UserAvatar user={previewPkg.sender} size="sm" />
                <div>
                  <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-600 dark:text-blue-400">
                    {TYPE_INFO[previewPkg.type]?.label || previewPkg.type} • {previewPkg.itemCount} Item(s)
                  </span>
                  <h3 className="text-base font-black text-slate-900 dark:text-white mt-0.5">
                    {previewPkg.title}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Shared by <strong>{previewPkg.sender?.name || 'Classmate'}</strong>
                    {previewPkg.note ? ` — "${previewPkg.note}"` : ''}
                  </p>
                </div>
              </div>

              <button
                onClick={() => handleImportCode(previewPkg.code, previewPkg.type)}
                disabled={importingCode === previewPkg.code}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-md shadow-emerald-500/25 flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition-all active:scale-95"
              >
                {importingCode === previewPkg.code ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                <span>Import Copy to My Account</span>
              </button>
            </div>

            {previewPkg.previewItems?.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-blue-500/15">
                {previewPkg.previewItems.map((pi, idx) => (
                  <div
                    key={idx}
                    className="px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800 text-xs"
                  >
                    <p className="font-bold text-slate-800 dark:text-slate-100 truncate">{pi.label}</p>
                    {pi.sub && <p className="text-[11px] text-slate-400 truncate">{pi.sub}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Quick Share Your Data Grid */}
      <div className="space-y-3">
        <h2 className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Quick Share Your Data
        </h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
          {[
            { type: 'schedule', title: 'Class Schedule', desc: 'Buong weekly timetable', icon: Calendar, accent: 'text-blue-600 dark:text-blue-400 bg-blue-500/12' },
            { type: 'reviewer', title: 'Quizzes & Reviewers', desc: 'Lahat ng AI reviewers', icon: GraduationCap, accent: 'text-indigo-600 dark:text-indigo-400 bg-indigo-500/12' },
            { type: 'subject', title: 'Subjects List', desc: 'Codes, rooms & profs', icon: BookOpen, accent: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/12' },
            { type: 'task', title: 'Tasks & Deadlines', desc: 'Active assignments', icon: CheckSquare, accent: 'text-amber-600 dark:text-amber-400 bg-amber-500/12' },
          ].map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.type}
                onClick={() => setShareModal({ isOpen: true, type: card.type, label: card.title })}
                className="spotlight-card p-4 rounded-2xl text-left space-y-2.5 cursor-pointer"
              >
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${card.accent}`}>
                  <Icon className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">{card.title}</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">{card.desc}</p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Tabs: Shared With Me vs My Sent Codes */}
      <div className="space-y-4">
        <div className="flex items-center gap-2 p-1.5 rounded-2xl bg-slate-200/60 dark:bg-slate-800/60 max-w-md">
          <button
            onClick={() => setActiveTab('incoming')}
            className={`flex-1 py-2 px-3 rounded-xl text-xs font-extrabold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
              activeTab === 'incoming'
                ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Inbox className="w-3.5 h-3.5" />
            <span>Shared With Me</span>
            {pendingIncomingCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-blue-600 text-white font-black">
                {pendingIncomingCount}
              </span>
            )}
          </button>
          <button
            onClick={() => setActiveTab('sent')}
            className={`flex-1 py-2 px-3 rounded-xl text-xs font-extrabold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
              activeTab === 'sent'
                ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Send className="w-3.5 h-3.5" />
            <span>My Share Codes ({sent.length})</span>
          </button>
        </div>

        {/* Incoming Direct Shares List */}
        {activeTab === 'incoming' && (
          <div className="glass-surface rounded-3xl p-5 sm:p-6 space-y-3">
            {loadingInbox ? (
              <p className="text-center text-xs text-slate-400 py-8">Loading shared items...</p>
            ) : incoming.length === 0 ? (
              <div className="text-center py-10 space-y-2">
                <Inbox className="w-8 h-8 mx-auto text-slate-400 opacity-60" />
                <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                  Wala pang direktang na-share sa iyo.
                </p>
                <p className="text-xs text-slate-400">
                  Kapag nag-send ang classmate mo ng schedule o reviewer sa account mo, lalabas agad ito rito.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {incoming.map((item) => {
                  const info = TYPE_INFO[item.type] || TYPE_INFO.schedule;
                  return (
                    <div
                      key={item._id}
                      className="spotlight-card p-4 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <UserAvatar user={item.sender} size="sm" />
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${info.color}`}>
                              {info.label}
                            </span>
                            {item.status === 'accepted' && (
                              <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                                Imported ✅
                              </span>
                            )}
                          </div>
                          <h4 className="text-sm font-black text-slate-900 dark:text-white truncate">
                            {item.title}
                          </h4>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            From <strong>{item.sender?.name || 'Classmate'}</strong>
                            {item.note ? ` • "${item.note}"` : ''}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          onClick={() => handleImportCode(item.code, item.type)}
                          disabled={importingCode === item.code}
                          className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer transition-all active:scale-95"
                        >
                          {importingCode === item.code ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Download className="w-3.5 h-3.5" />
                          )}
                          <span>{item.status === 'accepted' ? 'Re-Import' : 'Accept & Import'}</span>
                        </button>
                        <button
                          onClick={() => handleDecline(item._id)}
                          className="p-2 rounded-xl text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                          title="Dismiss"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* My Sent Share Codes List */}
        {activeTab === 'sent' && (
          <div className="glass-surface rounded-3xl p-5 sm:p-6 space-y-3">
            {loadingInbox ? (
              <p className="text-center text-xs text-slate-400 py-8">Loading your share codes...</p>
            ) : sent.length === 0 ? (
              <div className="text-center py-10 space-y-2">
                <Send className="w-8 h-8 mx-auto text-slate-400 opacity-60" />
                <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                  Wala ka pang nagagawang Share Code.
                </p>
                <p className="text-xs text-slate-400">
                  Pumili ng data sa itaas o pindutin ang Share button sa Schedule, Subjects, Tasks, o Exam Reviewer.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {sent.map((item) => {
                  const info = TYPE_INFO[item.type] || TYPE_INFO.schedule;
                  const link = `${window.location.origin}/share?code=${item.code}`;
                  return (
                    <div
                      key={item._id}
                      className="spotlight-card p-4 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${info.color}`}>
                            {info.label}
                          </span>
                          <span className="font-mono text-xs font-black tracking-widest px-2.5 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-blue-600 dark:text-blue-400">
                            {item.code}
                          </span>
                          <span className="text-[11px] text-slate-400 font-semibold">
                            {item.importCount} import(s)
                          </span>
                        </div>
                        <h4 className="text-sm font-black text-slate-900 dark:text-white truncate">
                          {item.title}
                        </h4>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => handleCopy(item.code, `c_${item._id}`)}
                          className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-blue-600 hover:text-white text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1 cursor-pointer transition-colors"
                        >
                          {copiedId === `c_${item._id}` ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>Code</span>
                        </button>
                        <button
                          onClick={() => handleCopy(link, `l_${item._id}`)}
                          className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-indigo-600 hover:text-white text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer transition-colors"
                        >
                          {copiedId === `l_${item._id}` ? 'Copied!' : 'Copy Link'}
                        </button>
                        <button
                          onClick={() => handleDeleteSent(item._id)}
                          className="p-2 rounded-xl text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                          title="Revoke share code"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Reusable Share Modal */}
      <ShareDataModal
        isOpen={shareModal.isOpen}
        onClose={() => {
          setShareModal({ isOpen: false, type: 'schedule', label: '' });
          fetchInbox();
        }}
        type={shareModal.type}
        itemLabel={shareModal.label}
      />
    </div>
  );
};

export default ShareHub;
